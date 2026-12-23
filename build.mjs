import fs from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const common = { bundle: true, platform: "node", target: "node22", define: { __MOD_VERSION__: JSON.stringify(version) }, logLevel: "warning" };

fs.rmSync("dist", { recursive: true, force: true });
await build({ ...common, entryPoints: ["src/loader/index.ts"], outfile: "dist/bsm-plus.mjs", format: "esm", external: ["7zip-bin"], banner: { js: "#!/usr/bin/env node" } });
fs.chmodSync("dist/bsm-plus.mjs", 0o755);
await build({ ...common, entryPoints: ["src/mod/main.ts", "src/mod/preload.ts"], outdir: "dist/mod", format: "cjs", external: ["electron"] });
fs.cpSync("themes", "dist/mod/themes", { recursive: true });
console.log(`BSM+ ${version} built`);
