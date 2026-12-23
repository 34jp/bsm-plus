import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { currentPackage } from "./platform.ts";
import { isVersion, MOD_VERSION, UPSTREAM_REPO } from "../shared.ts";

export interface Release {
  version: string;
  url: string;
  sha256: string;
  size: number;
}

const headers = { "User-Agent": `bsm-plus/${MOD_VERSION}`, Accept: "application/vnd.github+json" };

// BSM_PLUS_API is only for tests
const api = () => process.env.BSM_PLUS_API ?? "https://api.github.com";

export async function findRelease(tag = "latest"): Promise<Release> {
  const which = tag === "latest" ? "latest" : `tags/v${tag}`;
  const res = await fetch(`${api()}/repos/${UPSTREAM_REPO}/releases/${which}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} when looking for BSManager ${tag}`);

  const release: any = await res.json();
  const version = String(release.tag_name).replace(/^v/, "");
  if (!isVersion(version)) throw new Error(`Unknown version name: ${release.tag_name}`);

  const asset = release.assets?.find((a: any) => currentPackage().asset.test(a.name));
  if (!asset) throw new Error(`BSManager ${version} has no file for this system`);

  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? "")?.[1];
  if (!sha256) throw new Error(`BSManager ${version} has no checksum, so it is not installed`);
  return { version, url: asset.browser_download_url, sha256, size: asset.size };
}

export async function download(release: Release, file: string, onProgress?: (part: number) => void): Promise<void> {
  const res = await fetch(release.url, { headers: { "User-Agent": headers["User-Agent"] } });
  if (!res.ok || !res.body) throw new Error(`Download failed with ${res.status}`);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  const hash = createHash("sha256");
  const out = await fs.promises.open(file, "w");
  let done = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      await out.writeFile(chunk);
      done += chunk.length;
      onProgress?.(done / release.size);
    }
  } finally {
    await out.close();
  }
  if (hash.digest("hex") !== release.sha256) {
    fs.rmSync(file, { force: true });
    throw new Error("The downloaded file has the wrong checksum");
  }
}
