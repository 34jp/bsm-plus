import os from "node:os";
import path from "node:path";
import { app, dialog, safeStorage, shell } from "electron";
import { type Failure, fingerprint, MOD_REPO } from "../shared.ts";
import { readJson, writeJson } from "../json.ts";
import { redact } from "../redact.ts";

const tokenFile = () => path.join(app.getPath("userData"), "github-token.json");
const reportedFile = () => path.join(app.getPath("userData"), "reported.json");

/** On Linux without a keyring, Electron would only pretend to encrypt. */
export function canStoreToken(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  return process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text";
}

export function saveToken(token: string): boolean {
  if (token === "") {
    writeJson(tokenFile(), {}, 0o600);
    return true;
  }
  if (!canStoreToken() || !/^[\w-]{20,255}$/.test(token)) return false;
  writeJson(tokenFile(), { token: safeStorage.encryptString(token).toString("base64") }, 0o600);
  return true;
}

function loadToken(): string | undefined {
  const { token } = readJson<{ token?: string }>(tokenFile(), {});
  if (!token || !canStoreToken()) return undefined;
  try {
    return safeStorage.decryptString(Buffer.from(token, "base64"));
  } catch {
    return undefined;
  }
}

export const hasToken = () => loadToken() !== undefined;

export function buildIssue(f: Failure, token?: string): { title: string; body: string; id: string } {
  const id = fingerprint(f);
  const clean = (s: string) => redact(s, { username: os.userInfo().username, hostname: os.hostname(), secrets: token ? [token] : [] });
  const title = clean(`BSManager ${f.version} does not work (${f.kind})`);
  const body = [
    `BSManager: ${f.version}`,
    `BSM+: ${f.mod}`,
    `System: ${process.platform} ${process.arch}`,
    `Problem: ${f.kind}`,
    "",
    "```",
    clean(f.detail).replaceAll("```", "'''").slice(0, 4000),
    "```",
    "",
    `Fingerprint: ${id}`,
  ].join("\n");
  return { title, body, id };
}

async function github(token: string, route: string, body?: unknown): Promise<any> {
  const res = await fetch(`https://api.github.com/${route}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "bsm-plus" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}

const TEXT = {
  en: {
    message: (v: string) => `BSManager ${v} does not work with BSM+ yet`,
    detail: "You are back on the version before. Do you want to report this on GitHub? Your browser opens with the finished text, and nothing is sent until you submit it.",
    yes: "Open report", no: "Not now",
  },
  de: {
    message: (v: string) => `BSManager ${v} funktioniert noch nicht mit BSM+`,
    detail: "Du bist wieder auf der Version davor. Möchtest du das auf GitHub melden? Dein Browser öffnet sich mit dem fertigen Text, gesendet wird erst, wenn du ihn abschickst.",
    yes: "Bericht öffnen", no: "Jetzt nicht",
  },
};

/** Reports a failure once: by itself with token and permission, otherwise after asking. */
export async function report(f: Failure, options: { auto: boolean; force?: boolean }): Promise<void> {
  if (f.kind === "manual") return;
  const token = options.auto ? loadToken() : undefined;
  const { title, body, id } = buildIssue(f, token);
  const reported = readJson<string[]>(reportedFile(), []);
  if (reported.includes(id) && !options.force) return;
  const done = () => writeJson(reportedFile(), [...new Set([...reported, id])].slice(-200));

  if (token) {
    try {
      const query = encodeURIComponent(`repo:${MOD_REPO} is:issue in:body "${id}"`);
      const found = await github(token, `search/issues?q=${query}`);
      if (found.total_count === 0) await github(token, `repos/${MOD_REPO}/issues`, { title, body });
      return done();
    } catch (e) {
      console.error("[BSM+] automatic report failed:", (e as Error).message);
    }
  }

  const text = app.getLocale().startsWith("de") ? TEXT.de : TEXT.en;
  if (!options.force) {
    const { response } = await dialog.showMessageBox({
      type: "warning", message: text.message(f.version), detail: text.detail,
      buttons: [text.yes, text.no], defaultId: 0, cancelId: 1,
    });
    done(); // asking once is enough
    if (response !== 0) return;
  }
  const url = new URL(`https://github.com/${MOD_REPO}/issues/new`);
  url.searchParams.set("title", title);
  url.searchParams.set("body", body);
  await shell.openExternal(url.href);
}
