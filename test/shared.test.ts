import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { compareVersions, dataDir, type Failure, fingerprint, isVersion } from "../src/shared.ts";

const failure: Failure = {
  version: "1.5.0", mod: "0.1.0", kind: "crash", detail: "Stopped with code 1\nError: first",
};

test("versions sort from old to new, prereleases before the release", () => {
  const sorted = [
    "1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1",
    "1.0.0", "1.0.9", "1.0.10", "1.2.0", "2.0.0-alpha.1", "2.0.0", "10.0.0",
  ];
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(compareVersions(sorted[i - 1], sorted[i]) < 0, `${sorted[i - 1]} < ${sorted[i]}`);
    assert.ok(compareVersions(sorted[i], sorted[i - 1]) > 0, `${sorted[i]} > ${sorted[i - 1]}`);
  }
});

test("equal versions compare as 0, with or without a v", () => {
  assert.equal(compareVersions("1.2.3", "v1.2.3"), 0);
  assert.equal(compareVersions("1.2.3-beta.1", "1.2.3-beta.1"), 0);
});

test("comparing something that is not a version throws and names it", () => {
  assert.throws(() => compareVersions("1.2.3", "latest"), /Not a version: latest/);
  assert.throws(() => compareVersions("nope", "1.2.3"), /Not a version: nope/);
});

test("isVersion accepts versions and nothing else", () => {
  for (const v of ["1.2.3", "v1.2.3", "1.2.3-beta.1"]) assert.equal(isVersion(v), true, v);
  for (const v of ["", "1.2", "1.2.3.4", "../1.2.3", "1.2.3/..", "1.2.3-a/b", "1.2.3\n", 123, null, undefined]) {
    assert.equal(isVersion(v), false, String(v));
  }
});

test("the fingerprint is short and stable", () => {
  assert.match(fingerprint(failure), /^[0-9a-f]{12}$/);
  assert.equal(fingerprint(failure), fingerprint({ ...failure }));
});

test("the fingerprint ignores numbers in the first line and all later lines", () => {
  assert.equal(fingerprint(failure), fingerprint({ ...failure, detail: "Stopped with code 134\nsomething else" }));
});

test("the fingerprint changes with version, mod, kind and message", () => {
  const all = [
    failure,
    { ...failure, version: "1.5.1" },
    { ...failure, mod: "0.2.0" },
    { ...failure, kind: "timeout" as const },
    { ...failure, detail: "Another message" },
  ].map(fingerprint);
  assert.equal(new Set(all).size, all.length);
});

test("BSM_PLUS_HOME decides the data folder", () => {
  assert.equal(dataDir({ BSM_PLUS_HOME: "/x/home", XDG_DATA_HOME: "/x/data" }), "/x/home");
});

test("without BSM_PLUS_HOME the data folder follows XDG", { skip: process.platform === "win32" }, () => {
  const fallback = path.join(os.homedir(), ".local", "share", "bsm-plus");
  assert.equal(dataDir({ XDG_DATA_HOME: "/x/data" }), "/x/data/bsm-plus");
  assert.equal(dataDir({ XDG_DATA_HOME: "" }), fallback);
  assert.equal(dataDir({}), fallback);
});
