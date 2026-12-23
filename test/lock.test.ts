import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { acquireLock } from "../src/loader/lock.ts";
import { currentPackage } from "../src/loader/platform.ts";
import { files } from "../src/shared.ts";
import { writeJson } from "../src/json.ts";
import { tempDir } from "./temp.ts";

/** Tries to get the lock in another process. */
function otherProcess(dir: string): string {
  const url = new URL("../src/loader/lock.ts", import.meta.url).href;
  const code = `const { acquireLock } = await import(${JSON.stringify(url)});
    process.stdout.write((await acquireLock(${JSON.stringify(dir)})) ? "free" : "taken"); process.exit(0);`;
  return spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { encoding: "utf8" }).stdout;
}

test("only one process gets the lock, and it is free again afterwards", async (t) => {
  const dir = await tempDir(t);
  const unlock = await acquireLock(dir);
  assert.ok(unlock);
  assert.equal(otherProcess(dir), "taken");
  unlock();
  assert.equal(otherProcess(dir), "free");
});

test("a leftover lock with a reused pid does not count", { skip: process.platform === "win32" }, async (t) => {
  const dir = await tempDir(t);
  fs.mkdirSync(dir, { recursive: true });
  writeJson(files(dir).lock, { pid: process.ppid, started: "1" });
  assert.ok(await acquireLock(dir));
});

test("each system gets its own BSManager package", () => {
  const names = ["bs-manager_1.6.0_amd64.deb", "bs-manager-1.6.0-x64.nsis.7z", "BSManager-Setup-1.6.0.exe", "bs-manager-1.6.0.x86_64.rpm"];
  const pick = (platform: string) => names.filter((n) => currentPackage(platform, "x64").asset.test(n));
  assert.deepEqual(pick("linux"), ["bs-manager_1.6.0_amd64.deb"]);
  assert.deepEqual(pick("win32"), ["bs-manager-1.6.0-x64.nsis.7z"]);
  assert.throws(() => currentPackage("darwin", "arm64"), /64-bit Windows and Linux/);
});
