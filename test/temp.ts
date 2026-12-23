import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

/** A temporary folder that is deleted when the test is over. */
export async function tempDir(t: TestContext): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bsm-plus-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
