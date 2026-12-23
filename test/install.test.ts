import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { applyMod, extractDebData, isInstalled, removeOldVersions, versionDir } from "../src/loader/install.ts";
import { currentPackage } from "../src/loader/platform.ts";
import { tempDir } from "./temp.ts";

/** A minimal "ar" archive: 60 byte headers, contents padded to an even length. */
function ar(entries: [name: string, content: string][]): Buffer {
  const parts = entries.map(([name, content]) => {
    const header = name.padEnd(16) + "0".padEnd(12) + "0".padEnd(6) + "0".padEnd(6) + "100644".padEnd(8);
    return `${header}${String(content.length).padEnd(10)}\`\n${content}${content.length % 2 ? "\n" : ""}`;
  });
  return Buffer.from("!<arch>\n" + parts.join(""), "latin1");
}

async function debFile(t: TestContext, content: Buffer) {
  const dir = await tempDir(t);
  const deb = path.join(dir, "test.deb");
  fs.writeFileSync(deb, content);
  return { dir, deb };
}

for (const [what, control, data] of [
  ["even sizes", "12", "data"],
  ["an odd size before the data", "123", "data"],
  ["an odd data size", "12", "dat"],
]) {
  test(`data is taken out of a .deb with ${what}`, async (t) => {
    const { dir, deb } = await debFile(t, ar([
      ["debian-binary", "2.0\n"], ["control.tar.gz", control], ["data.tar.xz", data], ["_extra", "more"],
    ]));
    const file = extractDebData(deb, dir);
    assert.equal(file, path.join(dir, "data.tar.xz"));
    assert.equal(fs.readFileSync(file, "latin1"), data);
  });
}

test("names ending in a slash and other compressions work too", async (t) => {
  const { dir, deb } = await debFile(t, ar([["debian-binary/", "2.0\n"], ["data.tar.zst/", "data"]]));
  assert.equal(extractDebData(deb, dir), path.join(dir, "data.tar.zst"));
});

test("a file that is not a .deb is refused", async (t) => {
  const { dir, deb } = await debFile(t, Buffer.from("<html>not found</html>"));
  assert.throws(() => extractDebData(deb, dir), /Not a \.deb file/);
});

test("a .deb without data is refused", async (t) => {
  const { dir, deb } = await debFile(t, ar([["debian-binary", "2.0\n"], ["control.tar.gz", "123"]]));
  assert.throws(() => extractDebData(deb, dir), /has no data/);
});

const ASAR = Buffer.from([0, 1, 2, 250, 255, 10, 13]);

async function fakeVersion(t: TestContext) {
  const dir = await tempDir(t);
  const mod = path.join(dir, "mod");
  const resources = path.join(versionDir(dir, "1.5.0"), "resources");
  fs.mkdirSync(path.join(resources, "app.asar.unpacked"), { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar.unpacked", "native.node"), "native");
  fs.writeFileSync(path.join(resources, "app.asar"), ASAR);
  fs.writeFileSync(path.join(resources, "app-update.yml"), "provider: github");
  fs.mkdirSync(mod);
  fs.writeFileSync(path.join(mod, "main.js"), "// mod");
  return { dir, mod, resources };
}

function assertModded(resources: string) {
  assert.deepEqual(fs.readdirSync(resources).sort(), ["_bsm.asar", "_bsm.asar.unpacked", "app", "app-update.yml.off"]);
  assert.deepEqual(fs.readFileSync(path.join(resources, "_bsm.asar")), ASAR);
  assert.equal(fs.readFileSync(path.join(resources, "_bsm.asar.unpacked", "native.node"), "utf8"), "native");
  const pkg = JSON.parse(fs.readFileSync(path.join(resources, "app", "package.json"), "utf8"));
  assert.equal(pkg.version, "1.5.0");
  assert.equal(pkg.main, "main.js");
}

test("the mod is added and the original asar keeps its bytes", async (t) => {
  const { dir, mod, resources } = await fakeVersion(t);
  applyMod(dir, "1.5.0", mod);
  assertModded(resources);
  assert.equal(fs.readFileSync(path.join(resources, "app", "main.js"), "utf8"), "// mod");
});

test("adding the mod again only replaces the mod", async (t) => {
  const { dir, mod, resources } = await fakeVersion(t);
  applyMod(dir, "1.5.0", mod);
  fs.writeFileSync(path.join(resources, "app", "old.js"), "left over");
  fs.writeFileSync(path.join(mod, "main.js"), "// newer mod");
  applyMod(dir, "1.5.0", mod);
  assertModded(resources);
  assert.deepEqual(fs.readdirSync(path.join(resources, "app")).sort(), ["main.js", "package.json"]);
  assert.equal(fs.readFileSync(path.join(resources, "app", "main.js"), "utf8"), "// newer mod");
});

test("without app.asar the mod is not added", async (t) => {
  const { dir, mod, resources } = await fakeVersion(t);
  fs.rmSync(path.join(resources, "app.asar"));
  assert.throws(() => applyMod(dir, "1.5.0", mod), /app\.asar not found/);
  assert.equal(fs.existsSync(path.join(resources, "app")), false);
});

test("a version is installed when its program is there", async (t) => {
  const dir = await tempDir(t);
  fs.mkdirSync(versionDir(dir, "1.5.0"), { recursive: true });
  assert.equal(isInstalled(dir, "1.5.0"), false);
  fs.writeFileSync(path.join(versionDir(dir, "1.5.0"), currentPackage().exe), "");
  assert.equal(isInstalled(dir, "1.5.0"), true);
  assert.equal(isInstalled(dir, "1.5.1"), false);
  assert.equal(isInstalled(dir, undefined), false);
});

test("old versions are removed, the ones to keep stay", async (t) => {
  const dir = await tempDir(t);
  for (const v of ["1.0.0", "1.1.0", "1.2.0"]) {
    fs.mkdirSync(versionDir(dir, v), { recursive: true });
    fs.writeFileSync(path.join(versionDir(dir, v), currentPackage().exe), "");
  }
  removeOldVersions(dir, ["1.2.0", undefined, "1.1.0"]);
  assert.deepEqual(fs.readdirSync(path.join(dir, "versions")).sort(), ["1.1.0", "1.2.0"]);
});

test("removing old versions is fine when there are none", async (t) => {
  removeOldVersions(await tempDir(t), []);
});
