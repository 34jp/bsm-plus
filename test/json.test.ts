import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readJson, writeJson } from "../src/json.ts";
import { tempDir } from "./temp.ts";

test("a missing file gives the fallback", async (t) => {
  assert.deepEqual(readJson(path.join(await tempDir(t), "missing.json"), { a: 1 }), { a: 1 });
});

test("a broken file gives the fallback", async (t) => {
  const file = path.join(await tempDir(t), "broken.json");
  for (const text of ["", '{"a": ']) {
    fs.writeFileSync(file, text);
    assert.equal(readJson(file, "fallback"), "fallback");
  }
});

test("what is written can be read again, and no temporary file stays", async (t) => {
  const dir = path.join(await tempDir(t), "new", "folder");
  const file = path.join(dir, "a.json");
  writeJson(file, { old: true });
  const value = { text: "äöü", list: [1, null], deep: { yes: true } };
  writeJson(file, value);
  assert.deepEqual(readJson(file, null), value);
  assert.deepEqual(fs.readdirSync(dir), ["a.json"]);
});
