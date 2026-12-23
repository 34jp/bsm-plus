import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

declare const __MOD_VERSION__: string;
export const MOD_VERSION = typeof __MOD_VERSION__ === "string" ? __MOD_VERSION__ : "0.0.0-dev";
export const MOD_REPO = "34jp/bsm-plus";
export const UPSTREAM_REPO = "Zagrios/bs-manager";

/** A BSManager version that did not work together with this version of BSM+. */
export interface Failure {
  version: string;
  mod: string;
  kind: "crash" | "timeout" | "mod-error" | "missing-ui" | "manual";
  detail: string;
}

export interface State {
  current?: string;
  previous?: string;
  /** downloaded, but not started yet */
  ready?: string;
  bad?: Failure;
  lastCheck?: number;
}

/** Written by the mod, read by the loader. */
export interface Health {
  ok: boolean;
  kind?: Failure["kind"];
  detail?: string;
}

export type Request = { action: "check" | "restart" } | { action: "try"; version: string };

export function dataDir(env = process.env): string {
  if (env.BSM_PLUS_HOME) return env.BSM_PLUS_HOME;
  if (process.platform === "win32") {
    return path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "bsm-plus");
  }
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "bsm-plus");
}

/** BSManager's settings for BSM+. The same folder as "userData" in the mod. */
export function userDataDir(env = process.env): string {
  const base = env.BSM_PLUS_HOME || (process.platform === "win32"
    ? env.APPDATA || path.join(os.homedir(), "AppData", "Roaming")
    : env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"));
  return path.join(base, "bsm-plus");
}

export function files(dir: string) {
  return {
    state: path.join(dir, "state.json"),
    request: path.join(dir, "request.json"),
    health: path.join(dir, "health.json"),
    lock: path.join(dir, "loader.pid"),
    versions: path.join(dir, "versions"),
    downloads: path.join(dir, "downloads"),
  };
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export const isVersion = (v: unknown): v is string => typeof v === "string" && VERSION.test(v);

/** Semver order: negative if a is older than b. */
export function compareVersions(a: string, b: string): number {
  const x = VERSION.exec(a);
  const y = VERSION.exec(b);
  if (!x || !y) throw new Error(`Not a version: ${x ? b : a}`);
  for (let i = 1; i <= 3; i++) {
    const diff = Number(x[i]) - Number(y[i]);
    if (diff) return diff;
  }
  if (!x[4] || !y[4]) return (x[4] ? 0 : 1) - (y[4] ? 0 : 1);
  return x[4].localeCompare(y[4], "en", { numeric: true });
}

/** Same problem, same fingerprint, so nobody reports it twice. */
export function fingerprint(f: Failure): string {
  const firstLine = f.detail.split("\n")[0].replace(/\d+/g, "#");
  return createHash("sha256").update([f.version, f.mod, f.kind, firstLine].join("|")).digest("hex").slice(0, 12);
}
