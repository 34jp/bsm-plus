/** Runs inside BSManager's Electron, right before BSManager itself. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { app, type BrowserWindow, dialog, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, nativeImage, session, shell } from "electron";
import { dataDir, files, type Health, isVersion, MOD_VERSION, type Request, type State, userDataDir } from "../shared.ts";
import { loaderInfo } from "../loader/platform.ts";
import { readJson, writeJson } from "../json.ts";
import { canStoreToken, hasToken, report, saveToken } from "./report.ts";
import { isLogo, loadThemes, recolor } from "./themes.ts";
import { CHANNEL, type Settings, type Snapshot } from "./types.ts";

const ORIGINAL = path.join(process.resourcesPath, "_bsm.asar");
const loaderDir = process.env.BSM_PLUS_DIR;
const launcher = process.env.BSM_PLUS_LAUNCHER;
// Beat Saber is started from here and does not need to know any of this
delete process.env.BSM_PLUS_DIR;
delete process.env.BSM_PLUS_LAUNCHER;
const isForward = process.env.BSM_PLUS_FORWARD === "1";
delete process.env.BSM_PLUS_FORWARD;
const isWindows = process.platform === "win32";

let healthSent = false;
function sendHealth(health: Health): void {
  if (!loaderDir || healthSent) return;
  healthSent = true;
  writeJson(files(loaderDir).health, health);
}

function setupPaths(): void {
  const userData = userDataDir();
  // First start: take over BSManager's settings, so it finds the same Beat Saber versions.
  const config = path.join(userData, "config.json");
  const original = path.join(app.getPath("appData"), "bs-manager", "config.json");
  if (!fs.existsSync(config) && fs.existsSync(original)) {
    fs.mkdirSync(userData, { recursive: true });
    fs.copyFileSync(original, config);
  }
  app.setPath("userData", userData);
  (app as unknown as { setAppPath(dir: string): void }).setAppPath(ORIGINAL); // exists, but has no type
  // Shortcuts have to start the loader, the folder of this version is deleted at some point.
  // Not with setPath: on Windows, Chromium starts its own processes from that path.
  if (launcher && path.isAbsolute(launcher)) {
    const getPath = app.getPath.bind(app);
    app.getPath = (name) => (name === "exe" ? launcher : getPath(name));
  }

  // Links have to work after an update too, so Windows gets the path that stays the same.
  const linkTarget: [string?, string[]?] = isWindows && launcher ? [launcher, []] : [];
  const { setAsDefaultProtocolClient: add, removeAsDefaultProtocolClient: remove, isDefaultProtocolClient: has } = app;
  app.setAsDefaultProtocolClient = (protocol) => {
    // bsmanager:// links stay with the original BSManager if there is one
    const taken = !isWindows || app.getApplicationNameForProtocol("bsmanager://") !== "";
    return (protocol === "bsmanager" && taken) || add.call(app, protocol, ...linkTarget);
  };
  app.removeAsDefaultProtocolClient = (protocol) => remove.call(app, protocol, ...linkTarget);
  app.isDefaultProtocolClient = (protocol) => has.call(app, protocol, ...linkTarget);

  if (loaderDir) {
    app.relaunch = () => writeJson(files(loaderDir).request, { action: "restart" } satisfies Request);
  }
}

const settingsFile = () => path.join(app.getPath("userData"), "bsm-plus.json");
const userThemes = () => path.join(app.getPath("userData"), "themes");
const getSettings = (): Settings => ({
  theme: "bsm-plus", name: null, logo: null, autoReport: false, ...readJson<Partial<Settings>>(settingsFile(), {}),
});

let originalCss: string | undefined;
function readOriginalCss(): string {
  if (originalCss !== undefined) return originalCss;
  const root = path.join(ORIGINAL, "dist", "renderer");
  const found: string[] = [];
  for (const dir of [root, path.join(root, "assets")]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith(".css")) found.push(fs.readFileSync(path.join(dir, name), "utf8"));
    }
  }
  return (originalCss = found.join("\n"));
}

function snapshot(): Snapshot {
  const settings = getSettings();
  const themes = loadThemes([path.join(__dirname, "themes"), userThemes()]);
  const theme = themes.find((t) => t.id === settings.theme) ?? themes[0] ?? { id: "none", label: "BSManager" };
  let css = "";
  try {
    if (theme.background) css = recolor(readOriginalCss(), theme.background);
  } catch (e) {
    console.error("[BSM+] could not recolor BSManager:", e);
  }
  return {
    settings, themes, theme,
    name: settings.name ?? theme.name ?? "BSM+",
    logo: settings.logo ?? theme.logo ?? null,
    css: `${css}\n${theme.css ?? ""}`,
    hasToken: hasToken(), canStoreToken: canStoreToken(),
    modVersion: MOD_VERSION, bsmVersion: app.getVersion(),
    loader: loaderDir ? readJson<State>(files(loaderDir).state, {}) : {},
    managed: !!loaderDir,
  };
}

/** Only BSManager's own pages may talk to the mod, not a login page from the internet. */
function isOwnPage(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return !!frame && frame.parent === null && frame.url.startsWith("file://");
}

function setupIpc(): void {
  const handle = (channel: string, fn: (...args: any[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!isOwnPage(event)) throw new Error("Not allowed");
      return fn(...args);
    });
  const german = () => app.getLocale().startsWith("de");

  ipcMain.on(CHANNEL.snapshot, (event) => {
    event.returnValue = isOwnPage(event) ? snapshot() : null;
  });

  handle(CHANNEL.save, (s: Settings) => {
    writeJson(settingsFile(), {
      theme: String(s.theme),
      name: typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 40) : null,
      logo: isLogo(s.logo) ? s.logo : null,
      autoReport: s.autoReport === true,
    } satisfies Settings);
  });
  handle(CHANNEL.token, (token: unknown) => typeof token === "string" && saveToken(token.trim()));
  handle(CHANNEL.health, (health: Health) => {
    sendHealth(health);
    const { loader, settings } = snapshot();
    // back on the old version after a failed update
    if (health.ok && loader.bad && loader.bad.version !== app.getVersion()) {
      report(loader.bad, { auto: settings.autoReport }).catch((e) => console.error("[BSM+] report:", e));
    }
  });
  handle(CHANNEL.report, async () => {
    const { bad } = snapshot().loader;
    if (bad) await report(bad, { auto: false, force: true });
  });
  handle(CHANNEL.openThemes, async () => {
    fs.mkdirSync(userThemes(), { recursive: true });
    await shell.openPath(userThemes());
  });
  handle(CHANNEL.request, async (request: Request) => {
    if (!loaderDir) return false;
    if (request.action === "try") {
      if (!isVersion(request.version)) return false;
      const { response } = await dialog.showMessageBox({
        type: "warning",
        message: german()
          ? `Für BSManager ${request.version} gibt es noch keine neue BSM+ Version`
          : `There is no new BSM+ release for BSManager ${request.version} yet`,
        detail: german()
          ? "Es hat schon einmal nicht funktioniert und geht wahrscheinlich wieder kaputt. Wenn es nicht klappt, kommst du automatisch auf die jetzige Version zurück."
          : "It did not work before and will probably break again. If it does, you automatically come back to the version you have now.",
        buttons: german() ? ["Abbrechen", "Trotzdem versuchen"] : ["Cancel", "Try anyway"],
        defaultId: 0, cancelId: 0,
      });
      if (response !== 1) return false;
    } else if (request.action !== "check" && request.action !== "restart") {
      return false;
    }
    writeJson(files(loaderDir).request, request);
    if (request.action !== "check") app.quit();
    return true;
  });
  ipcMain.on(CHANNEL.icon, (event, png: unknown) => {
    if (!isOwnPage(event) || !isLogo(png)) return;
    const icon = nativeImage.createFromDataURL(png);
    const window = windows.get(event.sender.id);
    if (!icon.isEmpty() && window && !window.isDestroyed()) window.setIcon(icon);
  });
}

/** Windows starts BSManager directly for links and shortcuts. Let the loader do it instead. */
function handOverToLoader(): boolean {
  if (!isWindows || loaderDir || isForward) return false;
  const info = readJson<{ node?: string; script?: string }>(loaderInfo(dataDir()), {});
  if (!info.node || !info.script || !fs.existsSync(info.node) || !fs.existsSync(info.script)) return false;
  spawn(info.node, [info.script, ...process.argv.slice(1)], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  return true;
}

const windows = new Map<number, BrowserWindow>();

if (handOverToLoader()) app.exit();
else startMod();

function startMod(): void {
  try {
    setupPaths();
    setupIpc();
    app.on("browser-window-created", (_event, window) => {
      const { id } = window.webContents;
      windows.set(id, window);
      window.on("closed", () => windows.delete(id));
    });
    app.on("render-process-gone", (_event, _contents, details) => {
      if (details.reason !== "clean-exit") sendHealth({ ok: false, kind: "crash", detail: `Window crashed: ${details.reason}` });
    });
    app.whenReady().then(() => {
      session.defaultSession.registerPreloadScript({ type: "frame", id: "bsm-plus", filePath: path.join(__dirname, "preload.js") });
    }).catch((e) => sendHealth({ ok: false, kind: "mod-error", detail: String(e?.stack ?? e) }));

    const { main } = JSON.parse(fs.readFileSync(path.join(ORIGINAL, "package.json"), "utf8"));
    require(path.join(ORIGINAL, main));
  } catch (e) {
    sendHealth({ ok: false, kind: "mod-error", detail: String((e as Error)?.stack ?? e) });
    throw e;
  }
}
