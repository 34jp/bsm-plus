/** Runs in every BSManager window: name, logo, theme and the BSM+ settings. */
import { ipcRenderer } from "electron";
import { CHANNEL, type Snapshot } from "./types.ts";
import { openPanel } from "./panel.ts";

const ORIGINAL_NAME = "BSManager";
const LOGO = 'svg[viewBox="0 0 1000 1000"]';

if (location.protocol === "file:" && window.top === window) {
  const snapshot: Snapshot | null = ipcRenderer.sendSync(CHANNEL.snapshot);
  if (snapshot) start(snapshot);
}

/**
 * BSManager reads its accent colors and dark mode from here, so set them before it starts.
 * The user's own values are kept and come back with a theme that has no colors.
 */
function applyColors({ theme }: Snapshot): void {
  const savedKey = "bsm-plus:own-colors";
  // only when the theme changes, so colors picked in BSManager's settings stay
  if (localStorage.getItem("bsm-plus:theme") === theme.id) return;

  const values: Record<string, string | undefined> = {
    "first-color": theme.accent?.[0],
    "second-color": theme.accent?.[1],
    theme: theme.background && "dark",
  };
  const saved = localStorage.getItem(savedKey);
  const own: Record<string, string | null> = saved
    ? JSON.parse(saved)
    : Object.fromEntries(Object.keys(values).map((key) => [key, localStorage.getItem(key)]));

  let themed = false;
  for (const [key, value] of Object.entries(values)) {
    if (value) {
      localStorage.setItem(key, JSON.stringify(value));
      themed = true;
    } else if (saved) {
      if (own[key] === null) localStorage.removeItem(key);
      else localStorage.setItem(key, own[key]!);
    }
  }
  if (themed) localStorage.setItem(savedKey, JSON.stringify(own));
  else localStorage.removeItem(savedKey);
  localStorage.setItem("bsm-plus:theme", theme.id);
}

function start(snapshot: Snapshot): void {
  try {
    applyColors(snapshot);
  } catch (e) {
    console.error("[BSM+] accent colors:", e);
  }
  const found = { name: false, logo: false, sidebar: false };
  const isMainWindow = /\/index\.html$/.test(location.pathname);

  const update = () => {
    if (document.title === ORIGINAL_NAME && snapshot.name !== ORIGINAL_NAME) document.title = snapshot.name;

    for (const span of document.querySelectorAll("#window-title span")) {
      if (span.textContent === ORIGINAL_NAME && snapshot.name !== ORIGINAL_NAME && span.firstChild) span.firstChild.nodeValue = snapshot.name;
      if (span.textContent === snapshot.name) found.name = true;
    }
    if (document.querySelector(LOGO)) found.logo = true;

    const sidebar = document.querySelector("#nav-bar");
    if (sidebar) {
      found.sidebar = true;
      if (!sidebar.querySelector("#bsm-plus-button")) sidebar.append(createButton());
    }
  };

  function createButton(): HTMLElement {
    const button = document.createElement("button");
    button.id = "bsm-plus-button";
    button.title = "BSM+";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M20.7 3.3a1.6 1.6 0 0 0-2.2-.1L9 11.6l3.4 3.4 8.4-9.5a1.6 1.6 0 0 0-.1-2.2zM7.6 13.2A3.8 3.8 0 0 0 4 17c0 1.6-.8 2.6-2 3.2 1.4.9 3.2 1.3 4.8 1.1a4.3 4.3 0 0 0 4-4.8z");
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", () => openPanel());
    return button;
  }

  window.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = `
      #bsm-plus-button { width: 36px; height: 36px; margin: 2px 0 4px; border-radius: 6px; flex-shrink: 0;
        display: grid; place-items: center; color: ${snapshot.theme.accent?.[1] ?? "#ff4444"}; cursor: pointer; }
      #bsm-plus-button svg { width: 26px; height: 26px; fill: currentColor; }
      #bsm-plus-button:hover { background: rgb(127 127 127 / .25); }
      #bsm-plus-button:focus-visible { outline: 2px solid currentColor; }
      ${snapshot.logo ? `${LOGO} { background: url("${snapshot.logo}") center / contain no-repeat; } ${LOGO} > * { display: none; }` : ""}
      ${snapshot.css}`;
    document.head.append(style);
    update();
    new MutationObserver(update).observe(document.body, { childList: true, subtree: true, characterData: true });
    if (snapshot.logo) sendIcon(snapshot.logo);
    if (isMainWindow) checkHealth();
  });

  function checkHealth(): void {
    const begin = Date.now();
    const timer = setInterval(() => {
      update();
      const missing = Object.entries(found).filter(([, ok]) => !ok).map(([part]) => part);
      if (missing.length && Date.now() - begin < 20_000) return;
      clearInterval(timer);
      ipcRenderer.invoke(CHANNEL.health, missing.length
        ? { ok: false, kind: "missing-ui", detail: `Not found in the window: ${missing.join(", ")}` }
        : { ok: true });
    }, 250);
  }
}

/** The window icon has to be a PNG. */
function sendIcon(logo: string): void {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const scale = Math.min(256 / (image.width || 256), 256 / (image.height || 256));
    const [w, h] = [(image.width || 256) * scale, (image.height || 256) * scale];
    canvas.getContext("2d")!.drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
    ipcRenderer.send(CHANNEL.icon, canvas.toDataURL("image/png"));
  };
  image.src = logo;
}
