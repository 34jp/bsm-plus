import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compareVersions, dataDir, files, isVersion, MOD_VERSION, type Request, type State } from "../shared.ts";
import { readJson, writeJson } from "../json.ts";
import { findRelease } from "./github.ts";
import { applyMod, install, isInstalled, removeOldVersions, versionDir } from "./install.ts";
import { launch, type Outcome, takeRequest } from "./launch.ts";

const dir = dataDir();
const f = files(dir);
const here = import.meta.dirname;
const modDir = path.join(here, "mod");
const userData = path.join(process.env.BSM_PLUS_HOME || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "bsm-plus");

const CHECK_EVERY = 60 * 60 * 1000;
const say = (text: string) => console.log(`[BSM+] ${text}`);
const getState = () => readJson<State>(f.state, {});
function setState(change: Partial<State>): State {
  const state = { ...getState(), ...change };
  writeJson(f.state, state);
  return state;
}

function progress(): (part: number) => void {
  let last = -1;
  return (part) => {
    const percent = Math.floor(part * 100);
    if (percent < last + 10) return;
    last = percent;
    say(`Download ${percent} %`);
  };
}

/** Downloads a newer BSManager, but does not start it. */
async function prepareUpdate(force: boolean): Promise<void> {
  const state = getState();
  if (!force && Date.now() - (state.lastCheck ?? 0) < CHECK_EVERY) return;
  const release = await findRelease();
  setState({ lastCheck: Date.now() });

  if (state.current && compareVersions(release.version, state.current) <= 0) return;
  if (state.bad?.version === release.version || state.ready === release.version) return;
  say(`BSManager ${release.version} is new, downloading it`);
  await install(dir, release, progress());
  setState({ ready: release.version });
  say(`BSManager ${release.version} is used at the next start`);
}

const configFile = path.join(userData, "config.json");
const configBackup = path.join(dir, "config.backup.json");

interface Lock { pid: number; started: string }

/** Pids are used again after a while, together with the start time they are unique. */
function startTime(pid: number): string {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" ")[19];
  } catch {
    return "";
  }
}

function lockedByOther(): boolean {
  const lock = readJson<Lock | null>(f.lock, null);
  return !!lock?.started && lock.pid !== process.pid && startTime(lock.pid) === lock.started;
}

function unlock(): void {
  if (readJson<Lock | null>(f.lock, null)?.pid === process.pid) fs.rmSync(f.lock, { force: true });
}

/** Ubuntu and others only let programs with an AppArmor profile use Chromium's sandbox. */
function checkSandbox(): void {
  const read = (file: string) => {
    try { return fs.readFileSync(file, "utf8").trim(); } catch { return ""; }
  };
  const profile = "/etc/apparmor.d/bsm-plus";
  if (read("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") !== "1" || fs.existsSync(profile)) return;
  throw new Error(`Your system blocks the sandbox BSManager needs. Run this once, then start BSM+ again:

sudo tee ${profile} > /dev/null <<'END'
abi <abi/4.0>,
include <tunables/global>
profile bsm-plus "${f.versions}/*/bs-manager" flags=(unconfined) {
  userns,
}
END
sudo apparmor_parser -r ${profile}`);
}

async function run(args: string[]): Promise<number> {
  checkSandbox();
  let state = getState();

  // Already open: only pass on links and files, BSManager sends them to the open window.
  if (lockedByOther() && isInstalled(dir, state.current)) {
    spawn(path.join(versionDir(dir, state.current), "bs-manager"), args, { detached: true, stdio: "ignore" }).unref();
    return 0;
  }
  writeJson(f.lock, { pid: process.pid, started: startTime(process.pid) } satisfies Lock);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => { unlock(); process.exit(1); });
  }

  // A new BSM+ gets a new chance with a version that failed before.
  if (state.bad && state.bad.kind !== "manual" && state.bad.mod !== MOD_VERSION) {
    const again = isInstalled(dir, state.bad.version) ? state.bad.version : undefined;
    state = setState({ bad: undefined, ready: state.ready ?? again, lastCheck: 0 });
  }

  if (!isInstalled(dir, state.current) && !isInstalled(dir, state.ready)) {
    const release = await findRelease();
    say(`Installing BSManager ${release.version}`);
    await install(dir, release, progress());
    state = setState({ current: undefined, ready: release.version, lastCheck: Date.now() });
  }

  // A link opens a small window that cannot show whether a new version works.
  const hasLink = args.some((arg) => !arg.startsWith("-"));
  const waitWithUpdate = hasLink && isInstalled(dir, state.current);
  let version = isInstalled(dir, state.ready) && !waitWithUpdate ? state.ready : state.current!;
  let background: Promise<void> | undefined;
  const update = (force: boolean) => {
    background ??= prepareUpdate(force)
      .catch((e) => say(`Update check failed: ${e.message}`))
      .finally(() => { background = undefined; });
  };

  for (;;) {
    state = getState();
    const trial = version !== state.current;
    if (trial && fs.existsSync(configFile)) fs.copyFileSync(configFile, configBackup);
    if (!trial) update(false);

    const outcome = await start(version, {
      args: trial ? args.filter((arg) => arg.startsWith("-")) : args,
      trial,
      onRequest: () => update(true),
      onHealthy: () => {
        if (!trial) return;
        const { current, bad, ready } = getState();
        setState({
          current: version,
          previous: current,
          ready: ready === version ? undefined : ready,
          bad: bad?.version === version ? undefined : bad,
        });
        say(`BSManager ${version} works`);
      },
    });

    if (outcome.result === "failed" && trial) {
      say(`BSManager ${version} does not work with BSM+ ${MOD_VERSION}: ${outcome.failure.detail.split("\n")[0]}`);
      const { ready, current } = getState();
      setState({ bad: outcome.failure, ready: ready === version ? undefined : ready });
      if (fs.existsSync(configBackup)) fs.copyFileSync(configBackup, configFile);
      if (!isInstalled(dir, current)) {
        say("There is no older version to go back to.");
        return 1;
      }
      say(`Going back to ${current}`);
      version = current;
      continue;
    }

    const request = takeRequest(dir);
    state = getState();
    removeOldVersions(dir, [state.current, state.previous, state.ready, state.bad?.version]);
    if (!request || request.action === "check") break;
    version = await nextVersion(request, state);
    args = [];
  }

  unlock();
  await background; // finish a running download
  return 0;
}

async function start(version: string, options: Omit<Parameters<typeof launch>[0], "dir" | "version">): Promise<Outcome> {
  try {
    applyMod(dir, version, modDir);
  } catch (e) {
    if (!options.trial) throw e;
    const detail = (e as Error).message;
    return { result: "failed", failure: { version, mod: MOD_VERSION, kind: "mod-error", detail } };
  }
  return launch({ dir, version, ...options });
}

async function nextVersion(request: Request, state: State): Promise<string> {
  if (request.action === "try" && isVersion(request.version)) {
    if (!isInstalled(dir, request.version)) await install(dir, await findRelease(request.version), progress());
    return request.version;
  }
  return isInstalled(dir, state.ready) ? state.ready : state.current!;
}

function rollback(): number {
  const { current, previous } = getState();
  if (!current || !isInstalled(dir, previous)) {
    say("There is no older version.");
    return 1;
  }
  setState({
    current: previous, previous: undefined, ready: undefined,
    bad: { version: current, mod: MOD_VERSION, kind: "manual", detail: "Rolled back by the user" },
  });
  say(`Back to BSManager ${previous}. ${current} is not installed again by itself.`);
  return 0;
}

/** Adds the "bsm-plus" command and an entry in the app menu. */
function setup(): number {
  const command = path.join(os.homedir(), ".local", "bin", "bsm-plus");
  fs.mkdirSync(path.dirname(command), { recursive: true });
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  fs.writeFileSync(command, `#!/bin/sh\nBSM_PLUS_LAUNCHER="$0" exec ${quote(process.execPath)} ${quote(path.join(here, "bsm-plus.mjs"))} "$@"\n`);
  fs.chmodSync(command, 0o755);

  const share = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  const entry = path.join(share, "applications", "bsm-plus.desktop");
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, `[Desktop Entry]
Type=Application
Name=BSM+
Comment=BSManager with your own name, logo and look
Exec="${command}" %u
Icon=${path.join(here, "mod", "themes", "bsm-plus.svg")}
Categories=Utility;Game;
StartupWMClass=bsm-plus
MimeType=x-scheme-handler/bsmanager;x-scheme-handler/beatsaver;x-scheme-handler/bsplaylist;x-scheme-handler/modelsaber;x-scheme-handler/web+bsmap;
`);
  say(`Done. Start it with "bsm-plus" or from the app menu.`);
  return 0;
}

function status(): number {
  const s = getState();
  say(`BSM+ ${MOD_VERSION}`);
  say(`BSManager: ${s.current ?? "not installed"}, older: ${s.previous ?? "none"}, ready: ${s.ready ?? "none"}`);
  if (s.bad) say(`Not working: ${s.bad.version} (${s.bad.kind}: ${s.bad.detail.split("\n")[0]})`);
  return 0;
}

const HELP = `Usage: bsm-plus [command]

  (nothing)   start BSManager with BSM+
  update      look for a new BSManager now
  rollback    go back to the version before
  status      show the installed versions
  setup       add the command and the app menu entry`;

const [command, ...rest] = process.argv.slice(2);
const commands: Record<string, () => number | Promise<number>> = {
  update: async () => { await prepareUpdate(true); return status(); },
  rollback, status, setup,
  help: () => { console.log(HELP); return 0; },
};
commands["--help"] = commands.help;

try {
  const known = command && Object.hasOwn(commands, command) ? commands[command] : undefined;
  process.exitCode = known && rest.length === 0 ? await known() : await run(process.argv.slice(2));
} catch (e) {
  say(`Error: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  unlock();
}
