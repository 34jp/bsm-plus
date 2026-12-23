import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { download, findRelease, type Release } from "../src/loader/github.ts";
import { tempDir } from "./temp.ts";

const DEB = Buffer.from("pretend this is a .deb");
const SHA = createHash("sha256").update(DEB).digest("hex");
const RELEASES = "/repos/Zagrios/bs-manager/releases";

/** A local server in place of GitHub. Unknown paths answer 404. */
async function server(t: TestContext, answers: Record<string, unknown>): Promise<string> {
  const s = http.createServer((req, res) => {
    const answer = answers[req.url ?? ""];
    if (answer === undefined) res.writeHead(404).end("{}");
    else res.end(Buffer.isBuffer(answer) ? answer : JSON.stringify(answer));
  });
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const before = process.env.BSM_PLUS_API;
  process.env.BSM_PLUS_API = url;
  t.after(async () => {
    if (before === undefined) delete process.env.BSM_PLUS_API;
    else process.env.BSM_PLUS_API = before;
    s.closeAllConnections();
    await new Promise((done) => s.close(done));
  });
  return url;
}

const deb = (digest?: string) => ({
  name: process.platform === "win32" ? "bs-manager-1.5.0-x64.nsis.7z" : "bs-manager_1.5.0_amd64.deb", browser_download_url: "http://example.invalid/a.deb", size: DEB.length, digest,
});

test("the latest release is found with its .deb and checksum", async (t) => {
  await server(t, {
    [`${RELEASES}/latest`]: { tag_name: "v1.5.0", assets: [{ name: "bs-manager.rpm" }, deb(`sha256:${SHA}`)] },
  });
  assert.deepEqual(await findRelease(), {
    version: "1.5.0", url: "http://example.invalid/a.deb", sha256: SHA, size: DEB.length,
  });
});

test("a certain version is found by its tag", async (t) => {
  await server(t, { [`${RELEASES}/tags/v1.4.0`]: { tag_name: "v1.4.0", assets: [deb(`sha256:${SHA}`)] } });
  assert.equal((await findRelease("1.4.0")).version, "1.4.0");
});

test("a release without a usable checksum is refused", async (t) => {
  for (const digest of [undefined, "", "sha256:123", `md5:${SHA}`]) {
    await t.test(`digest ${digest}`, async (t) => {
      await server(t, { [`${RELEASES}/latest`]: { tag_name: "v1.5.0", assets: [deb(digest)] } });
      await assert.rejects(findRelease(), /has no checksum/);
    });
  }
});

test("a release without a file for this system is refused", async (t) => {
  await server(t, { [`${RELEASES}/latest`]: { tag_name: "v1.5.0", assets: [] } });
  await assert.rejects(findRelease(), /has no file for this system/);
});

test("a tag that is not a version is refused", async (t) => {
  await server(t, { [`${RELEASES}/latest`]: { tag_name: "../../evil", assets: [deb(`sha256:${SHA}`)] } });
  await assert.rejects(findRelease(), /Unknown version name/);
});

test("an error from GitHub is passed on", async (t) => {
  await server(t, {});
  await assert.rejects(findRelease("9.9.9"), /GitHub answered 404/);
});

async function release(t: TestContext, sha256: string): Promise<Release> {
  const url = await server(t, { "/a.deb": DEB });
  return { version: "1.5.0", url: `${url}/a.deb`, sha256, size: DEB.length };
}

test("a file with the right checksum is saved and progress reaches 1", async (t) => {
  const file = path.join(await tempDir(t), "new", "a.deb");
  const progress: number[] = [];
  await download(await release(t, SHA), file, (part) => progress.push(part));
  assert.deepEqual(fs.readFileSync(file), DEB);
  assert.equal(progress.at(-1), 1);
});

test("a file with the wrong checksum is refused and deleted", async (t) => {
  const file = path.join(await tempDir(t), "a.deb");
  await assert.rejects(download(await release(t, "0".repeat(64)), file), /wrong checksum/);
  assert.equal(fs.existsSync(file), false);
});

test("a missing download is refused and leaves no file", async (t) => {
  const file = path.join(await tempDir(t), "a.deb");
  const r = await release(t, SHA);
  await assert.rejects(download({ ...r, url: `${r.url}.gone` }, file), /Download failed with 404/);
  assert.equal(fs.existsSync(file), false);
});
