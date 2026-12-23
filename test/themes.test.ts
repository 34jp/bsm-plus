import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isLogo, loadThemes, recolor } from "../src/mod/themes.ts";
import { tempDir } from "./temp.ts";

const save = (dir: string, name: string, value: unknown) =>
  fs.writeFileSync(path.join(dir, name), typeof value === "string" ? value : JSON.stringify(value));

test("a theme is loaded with all its parts", async (t) => {
  const dir = await tempDir(t);
  const theme = {
    label: "Nice", name: "App", accent: ["#112233", "#AABBCC"], background: ["#000001", "#000002", "#000003"], css: "a{}",
  };
  save(dir, "nice.json", { ...theme, logo: "logo.svg" });
  save(dir, "logo.svg", "<svg/>");
  const logo = `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`;
  assert.deepEqual(loadThemes([dir]), [{ id: "nice", ...theme, logo }]);
});

test("broken JSON and missing folders are skipped", async (t) => {
  const dir = await tempDir(t);
  save(dir, "broken.json", '{"label": ');
  save(dir, "good.json", { label: "Good" });
  assert.deepEqual(loadThemes([path.join(dir, "missing"), dir]).map((x) => x.id), ["good"]);
});

test("bad colors are dropped, the rest of the theme stays", async (t) => {
  const dir = await tempDir(t);
  save(dir, "a.json", { label: "A", accent: ["red", "#112233"], background: ["#000001", "#000002"] });
  save(dir, "b.json", { label: "B", accent: "#112233", background: ["#000001", "#000002", "#00000g"] });
  for (const theme of loadThemes([dir])) {
    assert.equal(theme.label, theme.id.toUpperCase());
    assert.equal(theme.accent, undefined);
    assert.equal(theme.background, undefined);
  }
});

test("a logo path cannot leave the theme folder", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "a", "themes");
  fs.mkdirSync(dir, { recursive: true });
  save(root, "x.png", "secret");
  save(dir, "up.json", { logo: "../../x.png" });
  save(dir, "absolute.json", { logo: path.join(root, "x.png") });
  assert.deepEqual(loadThemes([dir]).map((x) => x.logo), [undefined, undefined]);
});

test("a later folder replaces a theme with the same name", async (t) => {
  const [first, second] = [await tempDir(t), await tempDir(t)];
  save(first, "a.json", { label: "Bundled" });
  save(second, "a.json", { label: "Own" });
  assert.deepEqual(loadThemes([first, second]).map((x) => x.label), ["Own"]);
});

const colors: [string, string, string] = ["#010203", "#040506", "#070809"];

test("hex colors are swapped", () => {
  assert.equal(
    recolor(".a{color:#202225}.b{color:#2C2F33}.c{color:#40444b}", colors),
    ".a{color:#010203}\n.b{color:#040506}\n.c{color:#070809}",
  );
});

test("rgb colors are swapped with and without commas", () => {
  assert.equal(recolor(".a{color:rgb(32, 34, 37)}", colors), ".a{color:rgb(1, 2, 3)}");
  assert.equal(recolor(".a{color:rgba(32,34,37,.5)}", colors), ".a{color:rgba(1,2,3,.5)}");
  assert.equal(recolor(".a{color:rgb(44 47 51 / var(--o))}", colors), ".a{color:rgb(4 5 6 / var(--o))}");
});

test("only declarations with a swapped color are copied", () => {
  assert.equal(recolor(".a{margin:0;background:#202225;color:#fff}", colors), ".a{background:#010203}");
});

test("keyframes are skipped", () => {
  const css = "@keyframes x{from{color:#202225}50%{color:#2c2f33}to{color:#40444b}}.a{color:#202225}";
  assert.equal(recolor(css, colors), ".a{color:#010203}");
});

test("white and other colors are left alone", () => {
  assert.equal(recolor(".a{color:#fff}.b{color:#ffffff}.c{color:rgb(255 255 255)}.d{color:rgb(132,34,37)}", colors), "");
});

const bundled = path.join(import.meta.dirname, "..", "themes");
const themes = new Map(loadThemes([bundled]).map((x) => [x.id, x]));

for (const file of fs.readdirSync(bundled).filter((n) => n.endsWith(".json"))) {
  test(`the bundled theme ${file} loads completely`, () => {
    const raw = JSON.parse(fs.readFileSync(path.join(bundled, file), "utf8"));
    const theme = themes.get(path.basename(file, ".json"));
    assert.ok(theme);
    assert.ok(raw.label);
    assert.equal(theme.label, raw.label);
    assert.deepEqual(theme.accent, raw.accent);
    assert.deepEqual(theme.background, raw.background);
    if (raw.logo) assert.ok(isLogo(theme.logo), "the logo is loaded");
  });
}

test("recolor never replaces a new color again", () => {
  assert.equal(recolor(".a{color:#202225}", ["#2c2f33", "#111111", "#222222"]), ".a{color:#2c2f33}");
});

test("recolor keeps the condition around a rule", () => {
  assert.equal(
    recolor("@media print{.a{color:#202225}}.b{color:#2c2f33}", ["#010203", "#111111", "#222222"]),
    "@media print{.a{color:#010203}}\n.b{color:#111111}",
  );
});
