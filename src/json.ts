import fs from "node:fs";
import path from "node:path";

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/** Write to a temporary file first, so a crash never leaves half a file. */
export function writeJson(file: string, value: unknown, mode = 0o644): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode });
  retry(() => fs.renameSync(tmp, file));
}

/** On Windows a file or folder is locked for a moment while a virus scanner or reader has it open. */
export function retry<T>(action: () => T, tries = process.platform === "win32" ? 50 : 1): T {
  for (let i = 1; ; i++) {
    try {
      return action();
    } catch (e) {
      if (i >= tries || !["EPERM", "EACCES", "EBUSY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}
