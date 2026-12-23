import fs from "node:fs";
import path from "node:path";
import { readJson } from "../json.ts";
import type { Theme } from "./types.ts";

const HEX = /^#[0-9a-f]{6}$/i;
const LOGO_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif",
};
export const MAX_LOGO = 2 * 1024 * 1024;
export const isLogo = (v: unknown): v is string =>
  typeof v === "string" && v.length < MAX_LOGO * 1.4 && /^data:image\/(svg\+xml|png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);

const colors = (v: unknown, n: number) =>
  Array.isArray(v) && v.length === n && v.every((c) => typeof c === "string" && HEX.test(c)) ? v : undefined;

function loadLogo(dir: string, logo: unknown): string | undefined {
  if (isLogo(logo)) return logo;
  if (typeof logo !== "string") return undefined;
  const file = path.join(dir, path.basename(logo)); // only files next to the theme
  const type = LOGO_TYPES[path.extname(file).toLowerCase()];
  try {
    if (!type || fs.statSync(file).size > MAX_LOGO) return undefined;
    return `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Broken parts of a theme are left out instead of breaking the app. */
export function loadThemes(dirs: string[]): Theme[] {
  const themes = new Map<string, Theme>();
  for (const dir of dirs) {
    const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort() : [];
    for (const file of names) {
      const raw = readJson<any>(path.join(dir, file), null);
      if (!raw || typeof raw !== "object") continue;
      const id = path.basename(file, ".json");
      themes.set(id, {
        id,
        label: typeof raw.label === "string" ? raw.label.slice(0, 40) : id,
        name: typeof raw.name === "string" ? raw.name.slice(0, 40) : undefined,
        logo: loadLogo(dir, raw.logo),
        accent: colors(raw.accent, 2) as Theme["accent"],
        background: colors(raw.background, 3) as Theme["background"],
        css: typeof raw.css === "string" ? raw.css : undefined,
      });
    }
  }
  return [...themes.values()];
}

// BSManager's own dark colors, see "main-color" in its tailwind.config.js
const ORIGINAL = ["#202225", "#2c2f33", "#40444b"];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const originalColor = new RegExp(
  ORIGINAL.map((hex) => {
    const [r, g, b] = rgb(hex);
    return `${hex}(?:[0-9a-f]{2})?(?![0-9a-f])|\\b${r}(?:, ?| )${g}(?:, ?| )${b}\\b`;
  }).join("|"),
  "gi",
);

/** One pass over the text, so a new color is never replaced again. */
function swapColors(text: string, background: string[]): string {
  return text.replace(originalColor, (found) => {
    if (found.startsWith("#")) {
      return background[ORIGINAL.indexOf(found.slice(0, 7).toLowerCase())] + found.slice(7);
    }
    const separator = /, ?| /.exec(found)![0]; // keep how it was written
    const index = ORIGINAL.findIndex((hex) => rgb(hex).join() === found.split(/, ?| /).join());
    return rgb(background[index]).join(separator);
  });
}

/**
 * BSManager has its colors baked into the CSS. Copy each rule that uses one and swap the color,
 * so new BSManager versions with new class names keep working.
 */
export function recolor(css: string, background: [string, string, string]): string {
  const out: string[] = [];
  const outer: string[] = []; // the @media and similar blocks around the current rule
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, before, body, end] of text.matchAll(/([^{}]*)(?:\{([^{}]*)\}|(\{|\}))/g)) {
    const selector = before.replace(/^[\s\S]*;/, "").trim();
    if (end === "{") outer.push(selector);
    else if (end === "}") outer.pop();
    else if (!selector.startsWith("@") && !outer.some((o) => /^@(-webkit-)?keyframes/.test(o))) {
      const changed = body.split(";").flatMap((declaration) => {
        const next = swapColors(declaration, background);
        return next === declaration ? [] : [next];
      });
      if (!changed.length) continue;
      const open = outer.map((o) => `${o}{`).join("");
      out.push(`${open}${selector}{${changed.join(";")}}${"}".repeat(outer.length)}`);
    }
  }
  return out.join("\n");
}
