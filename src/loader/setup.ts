import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Adds a way to start BSM+ and returns what to tell the user. */
export function setup(here: string): string {
  const script = path.join(here, "bsm-plus.mjs");
  return process.platform === "win32" ? setupWindows(here, script) : setupLinux(here, script);
}

function setupWindows(here: string, script: string): string {
  // The values go in as environment variables, so no name can break the script.
  const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const code = `
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in 'Programs', 'Desktop') {
      $link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($folder)) 'BSM+.lnk'))
      $link.TargetPath = $env:BSMP_NODE
      $link.Arguments = '"' + $env:BSMP_SCRIPT + '"'
      $link.IconLocation = $env:BSMP_ICON
      $link.WorkingDirectory = $env:USERPROFILE
      $link.Description = 'BSManager with your own name, logo and look'
      $link.WindowStyle = 7
      $link.Save()
    }`;
  execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", code], {
    env: { ...process.env, BSMP_NODE: process.execPath, BSMP_SCRIPT: script, BSMP_ICON: path.join(here, "mod", "themes", "bsm-plus.ico") },
    stdio: ["ignore", "ignore", "inherit"],
  });
  return "Done. Start BSM+ from the start menu or the desktop.";
}

function setupLinux(here: string, script: string): string {
  const command = path.join(os.homedir(), ".local", "bin", "bsm-plus");
  fs.mkdirSync(path.dirname(command), { recursive: true });
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  fs.writeFileSync(command, `#!/bin/sh\nBSM_PLUS_LAUNCHER="$0" exec ${quote(process.execPath)} ${quote(script)} "$@"\n`);
  fs.chmodSync(command, 0o755);

  const share = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  const entry = path.join(share, "applications", "bsm-plus.desktop");
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, `[Desktop Entry]
Type=Application
Name=BSM+
Comment=BSManager with your own name, logo and look
Exec="${command}" %u
Icon=${path.join(here, "mod", "themes", "bsm-plus.svg")}
Categories=Utility;Game;
StartupWMClass=bsm-plus
MimeType=x-scheme-handler/bsmanager;x-scheme-handler/beatsaver;x-scheme-handler/bsplaylist;x-scheme-handler/modelsaber;x-scheme-handler/web+bsmap;
`);
  return 'Done. Start it with "bsm-plus" or from the app menu.';
}
