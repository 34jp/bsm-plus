import path from "node:path";
import { files } from "../shared.ts";

/** What is different between the BSManager packages. */
export const PACKAGES = {
  linux: { asset: /_amd64\.deb$/, exe: "bs-manager" },
  win32: { asset: /-x64\.nsis\.7z$/, exe: "BSManager.exe" },
} as const;

export function currentPackage(platform: string = process.platform, arch: string = process.arch) {
  if (arch !== "x64" || !Object.hasOwn(PACKAGES, platform)) {
    throw new Error("BSM+ only works on 64-bit Windows and Linux");
  }
  return PACKAGES[platform as keyof typeof PACKAGES];
}

/**
 * Windows only: a link to the version in use. Shortcuts and web links point here,
 * because the folder of a version is deleted after a few updates.
 */
export const stableDir = (dir: string) => path.join(dir, "current");
export const stableExe = (dir: string) => path.join(stableDir(dir), PACKAGES.win32.exe);
/** Tells a BSManager that was started directly how to start the loader. */
export const loaderInfo = (dir: string) => path.join(path.dirname(files(dir).state), "loader.json");
