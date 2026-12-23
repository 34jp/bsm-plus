import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { files, type Failure, type Health, MOD_VERSION, type Request } from "../shared.ts";
import { readJson } from "../json.ts";
import { versionDir } from "./install.ts";
import { currentPackage, stableExe } from "./platform.ts";

export type Outcome = { result: "healthy" | "closed" } | { result: "failed"; failure: Failure };

// the first start on Windows waits for the virus scanner
const START_TIMEOUT = process.platform === "win32" ? 120_000 : 60_000;

interface Options {
  dir: string;
  version: string;
  args: string[];
  /** a new version that has to report "ok" first */
  trial: boolean;
  onHealthy?: () => void;
  onRequest?: (request: Request) => void;
  timeoutMs?: number;
}

export function takeRequest(dir: string): Request | undefined {
  const file = files(dir).request;
  const request = readJson<Request | undefined>(file, undefined);
  fs.rmSync(file, { force: true });
  return request;
}

/** Runs BSManager until it is closed. */
export function launch(o: Options): Promise<Outcome> {
  const f = files(o.dir);
  fs.rmSync(f.health, { force: true });
  fs.rmSync(f.request, { force: true });

  const child = spawn(path.join(versionDir(o.dir, o.version), currentPackage().exe), o.args, {
    stdio: ["ignore", "inherit", "pipe"],
    env: {
      ...process.env,
      BSM_PLUS_DIR: o.dir,
      BSM_PLUS_LAUNCHER: process.platform === "win32" ? stableExe(o.dir) : process.env.BSM_PLUS_LAUNCHER ?? process.argv[1],
    },
  });

  const stopChild = () => child.kill();
  process.once("exit", stopChild);

  let errors = "";
  child.stderr.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
    errors = (errors + chunk).slice(-8000);
  });

  return new Promise((resolve) => {
    let healthy = false;
    let failure: Failure | undefined;
    const started = Date.now();

    const fail = (kind: Failure["kind"], detail: string) => {
      failure = { version: o.version, mod: MOD_VERSION, kind, detail };
      child.kill();
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    };

    const checkHealth = () => {
      if (healthy || failure) return;
      const health = readJson<Health | undefined>(f.health, undefined);
      if (health?.ok) {
        healthy = true;
        o.onHealthy?.();
      } else if (health && o.trial) {
        fail(health.kind ?? "mod-error", health.detail ?? "unknown");
      } else if (o.trial && Date.now() - started > (o.timeoutMs ?? START_TIMEOUT)) {
        fail("timeout", "BSManager did not finish starting");
      }
    };

    const timer = setInterval(() => {
      checkHealth();
      // "check" is answered while BSManager runs, everything else after it closed
      if (readJson<Request | undefined>(f.request, undefined)?.action === "check") {
        o.onRequest?.(takeRequest(o.dir)!);
      }
    }, 250);

    child.on("error", (e) => {
      clearInterval(timer);
      resolve({ result: "failed", failure: { version: o.version, mod: MOD_VERSION, kind: "crash", detail: e.message } });
    });
    let ended = false;
    const end = (code: number | null, signal: NodeJS.Signals | null) => {
      if (ended) return;
      ended = true;
      process.off("exit", stopChild);
      child.stderr.destroy(); // a helper process may keep it open
      checkHealth();
      clearInterval(timer);
      if (failure) return resolve({ result: "failed", failure });
      if (healthy) return resolve({ result: "healthy" });
      if (code === 0) return resolve({ result: "closed" });
      const lines = errors.split("\n").filter((l) => /error|exception|cannot|failed|^\s+at /i.test(l)).slice(-15);
      const detail = [`Stopped with ${signal ?? `code ${code}`}`, ...lines].join("\n");
      resolve({ result: "failed", failure: { version: o.version, mod: MOD_VERSION, kind: "crash", detail } });
    };
    // "close" comes after the last error lines, but never while a helper process hangs
    child.on("close", end);
    child.on("exit", (code, signal) => setTimeout(end, 1000, code, signal));
  });
}
