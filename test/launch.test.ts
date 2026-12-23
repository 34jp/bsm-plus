import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { versionDir } from "../src/loader/install.ts";
import { launch } from "../src/loader/launch.ts";
import { MOD_VERSION } from "../src/shared.ts";
import { tempDir } from "./temp.ts";

const options = { skip: process.platform === "win32", timeout: 15_000 };
const version = "1.5.0";

/** Puts a shell script in place of BSManager. It must not print to stdout, that belongs to the test runner. */
async function fakeApp(t: TestContext, script: string): Promise<string> {
  const dir = await tempDir(t);
  fs.mkdirSync(versionDir(dir, version), { recursive: true });
  fs.writeFileSync(path.join(versionDir(dir, version), "bs-manager"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return dir;
}

const health = (json: string) => `echo '${json}' > "$BSM_PLUS_DIR/health.json"`;

test("an app that reports ok is healthy, and onHealthy is called once", options, async (t) => {
  const dir = await fakeApp(t, `${health('{"ok":true}')}\nexec sleep 0.7`);
  let calls = 0;
  assert.deepEqual(await launch({ dir, version, args: [], trial: true, onHealthy: () => calls++ }), { result: "healthy" });
  assert.equal(calls, 1);
});

test("an app closed with code 0 before it reports is just closed", options, async (t) => {
  const dir = await fakeApp(t, "exit 0");
  assert.deepEqual(await launch({ dir, version, args: [], trial: true }), { result: "closed" });
});

test("a health file from the last start does not count", options, async (t) => {
  const dir = await fakeApp(t, "exit 0");
  fs.writeFileSync(path.join(dir, "health.json"), '{"ok":true}');
  assert.deepEqual(await launch({ dir, version, args: [], trial: true }), { result: "closed" });
});

test("a crash is reported with its exit code and error lines", options, async (t) => {
  const dir = await fakeApp(t, 'echo "just noise" >&2\necho "Error: broken" >&2\nexit 3');
  assert.deepEqual(await launch({ dir, version, args: [], trial: false }), {
    result: "failed",
    failure: { version, mod: MOD_VERSION, kind: "crash", detail: "Stopped with code 3\nError: broken" },
  });
});

test("a missing program is reported as a crash", options, async (t) => {
  const outcome = await launch({ dir: await tempDir(t), version, args: [], trial: false });
  assert.ok(outcome.result === "failed");
  assert.equal(outcome.failure.kind, "crash");
  assert.match(outcome.failure.detail, /ENOENT/);
});

test("a trial that reports a problem is stopped and fails with it", options, async (t) => {
  const dir = await fakeApp(t, `${health('{"ok":false,"kind":"missing-ui","detail":"no window"}')}\nexec sleep 10`);
  const started = Date.now();
  assert.deepEqual(await launch({ dir, version, args: [], trial: true }), {
    result: "failed", failure: { version, mod: MOD_VERSION, kind: "missing-ui", detail: "no window" },
  });
  assert.ok(Date.now() - started < 5000, "the app was stopped early");
});

test("a trial that never reports runs into the timeout", options, async (t) => {
  const dir = await fakeApp(t, "exec sleep 10");
  const started = Date.now();
  const outcome = await launch({ dir, version, args: [], trial: true, timeoutMs: 100 });
  assert.ok(outcome.result === "failed");
  assert.equal(outcome.failure.kind, "timeout");
  assert.ok(Date.now() - started < 5000, "the app was stopped early");
});
