// Runs the real BSManager with BSM+: install, update, broken update. Needs a desktop (or xvfb).
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const OLD = "1.5.6";
const NEW = "1.6.0";
const windows = process.platform === "win32";
const dir = process.env.BSM_PLUS_HOME ?? fs.mkdtempSync(path.join(os.tmpdir(), "bsm-smoke-"));
const shots = path.resolve("smoke");
fs.mkdirSync(shots, { recursive: true });
let loaderEnd;
const file = (name) => path.join(dir, name);
const read = (name) => { try { return JSON.parse(fs.readFileSync(file(name), "utf8")); } catch { return {}; } };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, check, seconds = 180) {
  for (let i = 0; i < seconds * 4; i++) {
    if (check()) return console.log(`ok: ${what}`);
    if (loaderEnd !== undefined && !what.includes("ends") && !what.includes("direct")) break;
    await sleep(250);
  }
  screenshot("failed");
  throw new Error(`Failed: ${what}\nstate ${JSON.stringify(read("state.json"))}\nhealth ${JSON.stringify(read("health.json"))}`);
}

function screenshot(name) {
  const target = path.join(shots, `${process.platform}-${name}.png`);
  try {
    if (!windows) return execFileSync("import", ["-window", "root", target]);
    execFileSync("powershell", ["-NoProfile", "-Command", `
      Add-Type -AssemblyName System.Windows.Forms, System.Drawing
      $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
      $i.Save($env:SHOT)`], { env: { ...process.env, SHOT: target } });
  } catch (e) {
    console.log(`no screenshot: ${e.message}`);
  }
}

/** Closes the window like a user would. */
function closeApp() {
  try {
    if (windows) execFileSync("taskkill", ["/IM", "BSManager.exe"], { stdio: "ignore" });
    else execFileSync("pkill", ["-o", "-f", file("versions")]);
  } catch { /* already closed */ }
}

// GitHub's real release data, but this server decides which one is the latest
let latest = OLD;
const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
const server = http.createServer(async (req, res) => {
  const tag = /tags\/v(.+)$/.exec(req.url)?.[1] ?? latest;
  const real = await fetch(`https://api.github.com/repos/Zagrios/bs-manager/releases/tags/v${tag}`, { headers });
  res.writeHead(real.status).end(await real.text());
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const env = { ...process.env, BSM_PLUS_HOME: dir, BSM_PLUS_API: `http://127.0.0.1:${server.address().port}` };
const loader = spawn(process.execPath, ["dist/bsm-plus.mjs"], { env, stdio: "inherit" });
loader.on("exit", (code) => { loaderEnd = code; });

await until(`installs and starts ${OLD}`, () => read("state.json").current === OLD && read("health.json").ok, 400);
await sleep(4000);
screenshot("1-old");

latest = NEW;
fs.writeFileSync(file("request.json"), '{"action":"check"}');
await until(`downloads ${NEW} while running`, () => read("state.json").ready === NEW, 400);
fs.writeFileSync(file("request.json"), '{"action":"restart"}');
closeApp();
await until(`updates to ${NEW}`, () => read("state.json").current === NEW && read("health.json").ok);
await sleep(4000);
screenshot("2-new");

const broken = path.join(dir, "versions", "9.9.9");
fs.cpSync(path.join(dir, "versions", OLD), broken, { recursive: true });
fs.rmSync(path.join(broken, "resources", "_bsm.asar"));
// "Try anyway" is for a version that failed before
fs.writeFileSync(file("state.json"), JSON.stringify({
  ...read("state.json"), bad: { version: "9.9.9", mod: "0.1.0", kind: "timeout", detail: "test" },
}));
fs.writeFileSync(file("request.json"), '{"action":"try","version":"9.9.9"}');
closeApp();
await until("goes back after a broken update", () => read("state.json").bad?.kind === "mod-error" && read("health.json").ok);
if (read("state.json").current !== NEW) throw new Error("wrong version after going back");
await sleep(3000);
screenshot("3-rollback");
closeApp(); // the question about the report
await sleep(1000);
closeApp();
await until("the loader ends with BSManager", () => loaderEnd !== undefined, 60);

if (windows) {
  // like a click on a web link: Windows starts the "current" folder without the loader
  fs.rmSync(file("health.json"), { force: true });
  spawn(path.join(dir, "current", "BSManager.exe"), [], { env, stdio: "ignore", detached: true }).unref();
  await until("a direct start goes through the loader", () => read("health.json").ok);
  closeApp();
}
await sleep(2000);
console.log("All good");
process.exit(0);
