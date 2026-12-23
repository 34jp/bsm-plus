import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { files } from "../shared.ts";
import { writeJson } from "../json.ts";
import { download, type Release } from "./github.ts";

const run = promisify(execFile);

export const versionDir = (dir: string, version: string) => path.join(files(dir).versions, version);
export const isInstalled = (dir: string, version?: string): version is string =>
  !!version && fs.existsSync(path.join(versionDir(dir, version), "bs-manager"));

/** A .deb is an "ar" archive. This copies data.tar.* out of it and returns its path. */
export function extractDebData(deb: string, targetDir: string): string {
  const buf = fs.readFileSync(deb);
  if (buf.toString("latin1", 0, 8) !== "!<arch>\n") throw new Error("Not a .deb file");
  for (let pos = 8; pos + 60 <= buf.length; ) {
    const name = buf.toString("latin1", pos, pos + 16).trim().replace(/\/$/, "");
    const size = Number(buf.toString("latin1", pos + 48, pos + 58).trim());
    if (!Number.isInteger(size)) break;
    const start = pos + 60;
    if (/^data\.tar(\.(xz|gz|zst|bz2))?$/.test(name)) {
      const target = path.join(targetDir, name);
      fs.writeFileSync(target, buf.subarray(start, start + size));
      return target;
    }
    pos = start + size + (size % 2);
  }
  throw new Error("The .deb file has no data");
}

export async function install(dir: string, release: Release, onProgress?: (part: number) => void): Promise<void> {
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error("BSM+ can only install BSManager on 64-bit Linux for now");
  }
  if (isInstalled(dir, release.version)) return;

  const f = files(dir);
  fs.mkdirSync(f.downloads, { recursive: true });
  const work = fs.mkdtempSync(path.join(f.downloads, `${release.version}-`));
  try {
    const deb = path.join(work, "bs-manager.deb");
    await download(release, deb, onProgress);
    const data = extractDebData(deb, work);
    await run("tar", ["-xf", data, "-C", work, "./opt/BSManager"]);

    fs.mkdirSync(f.versions, { recursive: true });
    const target = versionDir(dir, release.version);
    // another loader may have been faster
    if (!isInstalled(dir, release.version)) {
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(path.join(work, "opt", "BSManager"), target);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Electron starts app.asar, and if there is none, the folder app/. So the original is only
 * renamed, never changed, and app/ holds the mod, which then starts the original.
 */
export function applyMod(dir: string, version: string, modDir: string): void {
  const resources = path.join(versionDir(dir, version), "resources");
  const at = (name: string) => path.join(resources, name);
  const move = (from: string, to: string) => {
    if (fs.existsSync(at(from))) fs.renameSync(at(from), at(to));
  };
  move("app.asar.unpacked", "_bsm.asar.unpacked");
  move("app.asar", "_bsm.asar");
  // Updates come from the loader. Without these two, BSManager's own updater turns itself off.
  move("app-update.yml", "app-update.yml.off");
  move("package-type", "package-type.off");
  if (!fs.existsSync(at("_bsm.asar"))) throw new Error("app.asar not found, BSManager is packed differently now");

  fs.rmSync(at("app"), { recursive: true, force: true });
  fs.cpSync(modDir, at("app"), { recursive: true });
  writeJson(at("app/package.json"), {
    name: "bsm-plus",
    desktopName: "bsm-plus.desktop",
    version, // BSManager shows and compares this one
    main: "main.js",
  });
}

export function removeOldVersions(dir: string, keep: (string | undefined)[]): void {
  for (const name of fs.existsSync(files(dir).versions) ? fs.readdirSync(files(dir).versions) : []) {
    if (!keep.includes(name)) fs.rmSync(versionDir(dir, name), { recursive: true, force: true });
  }
}

