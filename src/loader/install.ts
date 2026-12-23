import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { files } from "../shared.ts";
import { retry, writeJson } from "../json.ts";
import { download, type Release } from "./github.ts";
import { currentPackage, stableDir } from "./platform.ts";

const run = promisify(execFile);

export const versionDir = (dir: string, version: string) => path.join(files(dir).versions, version);
export const isInstalled = (dir: string, version?: string): version is string =>
  !!version && fs.existsSync(path.join(versionDir(dir, version), currentPackage().exe));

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

async function unpackDeb(archive: string, work: string): Promise<string> {
  await run("tar", ["-xf", extractDebData(archive, work), "-C", work, "./opt/BSManager"]);
  return path.join(work, "opt", "BSManager");
}

async function unpack7z(archive: string, work: string): Promise<string> {
  const { path7za } = await import("7zip-bin"); // the tar in Windows 10 cannot read this format
  const target = path.join(work, "app");
  await run(path7za, ["x", archive, `-o${target}`, "-y", "-bso0", "-bsp0"], { windowsHide: true });
  return target;
}

export async function install(dir: string, release: Release, onProgress?: (part: number) => void): Promise<void> {
  currentPackage(); // stops on other systems before the download
  if (isInstalled(dir, release.version)) return;

  const f = files(dir);
  fs.mkdirSync(f.downloads, { recursive: true });
  const work = fs.mkdtempSync(path.join(f.downloads, `${release.version}-`));
  try {
    const archive = path.join(work, "bs-manager.package");
    await download(release, archive, onProgress);
    const unpacked = process.platform === "win32" ? await unpack7z(archive, work) : await unpackDeb(archive, work);

    fs.mkdirSync(f.versions, { recursive: true });
    const target = versionDir(dir, release.version);
    // another loader may have been faster
    if (!isInstalled(dir, release.version)) {
      fs.rmSync(target, { recursive: true, force: true });
      retry(() => fs.renameSync(unpacked, target));
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 10 });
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
    if (fs.existsSync(at(from))) retry(() => fs.renameSync(at(from), at(to)));
  };
  move("app.asar.unpacked", "_bsm.asar.unpacked");
  move("app.asar", "_bsm.asar");
  // Updates come from the loader. Without these two, BSManager's own updater turns itself off.
  move("app-update.yml", "app-update.yml.off");
  move("package-type", "package-type.off");
  if (!fs.existsSync(at("_bsm.asar"))) throw new Error("app.asar not found, BSManager is packed differently now");

  fs.rmSync(at("app"), { recursive: true, force: true, maxRetries: 10 });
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
    if (keep.includes(name)) continue;
    try {
      fs.rmSync(versionDir(dir, name), { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // still in use, it goes the next time
    }
  }
}

/** Points the "current" folder to this version. A junction needs no admin rights. */
export function linkStable(dir: string, version: string): void {
  const link = stableDir(dir);
  fs.rmSync(link, { force: true, recursive: false, maxRetries: 3 });
  fs.symlinkSync(versionDir(dir, version), link, "junction");
}
