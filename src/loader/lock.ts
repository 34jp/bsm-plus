import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import { files } from "../shared.ts";
import { readJson, writeJson } from "../json.ts";

/** Makes sure that only one loader runs for a folder. Returns undefined if there is one already. */
export async function acquireLock(dir: string): Promise<(() => void) | undefined> {
  return process.platform === "win32" ? pipeLock(dir) : fileLock(dir);
}

/** A named pipe has one owner and is gone when the process ends, however it ends. */
function pipeLock(dir: string): Promise<(() => void) | undefined> {
  const id = createHash("sha256").update(dir.toLowerCase()).digest("hex").slice(0, 16);
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => socket.destroy());
    server.once("error", (e: NodeJS.ErrnoException) =>
      e.code === "EADDRINUSE" || e.code === "EACCES" ? resolve(undefined) : reject(e));
    server.listen(`\\\\.\\pipe\\bsm-plus-${id}`, () => resolve(() => server.close()));
    server.unref();
  });
}

interface Lock { pid: number; started: string }

/** Pids are used again after a while, together with the start time they are unique. */
function startTime(pid: number): string {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" ")[19];
  } catch {
    return "";
  }
}

function fileLock(dir: string): (() => void) | undefined {
  const file = files(dir).lock;
  const read = () => readJson<Lock | null>(file, null);
  const lock = read();
  if (lock?.started && lock.pid !== process.pid && startTime(lock.pid) === lock.started) return undefined;
  writeJson(file, { pid: process.pid, started: startTime(process.pid) } satisfies Lock);
  return () => {
    if (read()?.pid === process.pid) fs.rmSync(file, { force: true });
  };
}
