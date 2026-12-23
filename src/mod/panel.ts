import { ipcRenderer } from "electron";
import { CHANNEL, type Settings, type Snapshot } from "./types.ts";

const EN = {
  look: "Look", theme: "Theme", name: "Name", logo: "Logo", choose: "Choose image", reset: "Use the theme's",
  themes: "Open themes folder", apply: "Apply", close: "Close", reload: "Applying reloads the window.",
  logoBad: "Please use a PNG, JPG, WebP, GIF or SVG under 2 MB.",
  updates: "Updates", version: (b: string, m: string) => `BSManager ${b} with BSM+ ${m}`,
  ready: (v: string) => `BSManager ${v} is downloaded and is used at the next start.`, restart: "Restart now",
  bad: (v: string) => `BSManager ${v} does not work with this BSM+ yet. You are staying on the version before.`,
  tryAgain: "Try anyway", report: "Report on GitHub", check: "Look for updates",
  checking: "Looking for updates. If there is one, it is downloaded and shown here.", unmanaged: "Started without the loader, so there are no updates.",
  reports: "Reports", auto: "Report broken updates by itself",
  autoHelp: "Sends version, error and system type to the public BSM+ GitHub page. User names, IPs and tokens are removed first. Without this you are asked each time.",
  token: "GitHub token", tokenSaved: "A token is saved.", tokenHelp: "Needs a classic token with public_repo. Careful: that token can write to all your public repositories.",
  noKeyring: "No keyring was found, so a token cannot be stored safely.", save: "Save", remove: "Remove", tokenBad: "That does not look like a token.",
};
const DE: typeof EN = {
  look: "Aussehen", theme: "Theme", name: "Name", logo: "Logo", choose: "Bild auswählen", reset: "Vom Theme nehmen",
  themes: "Themes-Ordner öffnen", apply: "Übernehmen", close: "Schließen", reload: "Beim Übernehmen lädt das Fenster neu.",
  logoBad: "Bitte ein PNG, JPG, WebP, GIF oder SVG unter 2 MB nehmen.",
  updates: "Updates", version: (b, m) => `BSManager ${b} mit BSM+ ${m}`,
  ready: (v) => `BSManager ${v} ist geladen und wird beim nächsten Start benutzt.`, restart: "Jetzt neu starten",
  bad: (v) => `BSManager ${v} funktioniert mit diesem BSM+ noch nicht. Du bleibst auf der Version davor.`,
  tryAgain: "Trotzdem versuchen", report: "Auf GitHub melden", check: "Nach Updates suchen",
  checking: "Suche läuft. Wenn es ein Update gibt, wird es geladen und hier angezeigt.", unmanaged: "Ohne Loader gestartet, darum gibt es keine Updates.",
  reports: "Berichte", auto: "Kaputte Updates automatisch melden",
  autoHelp: "Schickt Version, Fehler und Systemart an die öffentliche GitHub-Seite von BSM+. Benutzernamen, IPs und Tokens werden vorher entfernt. Ohne das wirst du jedes Mal gefragt.",
  token: "GitHub-Token", tokenSaved: "Ein Token ist gespeichert.", tokenHelp: "Braucht einen classic Token mit public_repo. Achtung: Der darf in alle deine öffentlichen Repos schreiben.",
  noKeyring: "Kein Schlüsselbund gefunden, darum kann kein Token sicher gespeichert werden.", save: "Speichern", remove: "Entfernen", tokenBad: "Das sieht nicht wie ein Token aus.",
};

type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

const CSS = `
:host { all: initial; color-scheme: dark; }
::placeholder { color: #a3a9b2; }
* { box-sizing: border-box; }
.back { position: fixed; inset: 0; z-index: 99999; display: grid; place-items: center; background: rgb(0 0 0 / .55); -webkit-app-region: no-drag; }
.panel { width: min(560px, calc(100vw - 48px)); max-height: calc(100vh - 64px); overflow: auto; scrollbar-width: thin; padding: 24px; border-radius: 12px;
  background: var(--bg); color: #eceef1; font: 14px/1.5 system-ui, sans-serif; }
header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
h1 { margin: 0; font-size: 20px; } h2 { margin: 24px 0 8px; font-size: 15px; } p { margin: 0 0 8px; color: #b9bec6; }
.themes { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; margin-bottom: 12px; }
.theme { display: flex; flex-direction: column; align-items: stretch; padding: 0; overflow: hidden; text-align: left; border: 2px solid transparent; }
.theme[aria-pressed=true] { border-color: var(--accent); }
.swatch { display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 10px; }
.swatch i { width: 14px; height: 14px; border-radius: 50%; } .theme b { display: block; padding: 6px 10px; font-weight: 600; }
button { padding: 7px 12px; border: 0; border-radius: 6px; background: var(--field); color: inherit; font: inherit; cursor: pointer; }
button:hover { filter: brightness(1.15); } button.main { background: var(--accent); color: var(--on-accent); font-weight: 600; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; } .row > span { width: 48px; }
input[type=text], input[type=password] { flex: 1; min-width: 160px; padding: 7px 10px; border: 0; border-radius: 6px; background: var(--field); color: inherit; font: inherit; }
input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--accent); } img { width: 40px; height: 40px; object-fit: contain; }
.error { color: #ff9b9b; } .box { padding: 12px; border-radius: 8px; background: var(--field); margin-bottom: 8px; } .box p { color: inherit; } .box button { background: var(--bg); }
footer { display: flex; align-items: center; gap: 12px; margin-top: 24px; } footer p { flex: 1; margin: 0; }`;

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150;
};

export function openPanel(): void {
  if (document.querySelector("#bsm-plus-panel")) return;
  const snapshot: Snapshot = ipcRenderer.sendSync(CHANNEL.snapshot);
  const language = localStorage.getItem("language")?.replaceAll('"', "") || navigator.language;
  const t = language.startsWith("de") ? DE : EN;
  const draft: Settings = { ...snapshot.settings, theme: snapshot.theme.id };

  const host = el("div", { id: "bsm-plus-panel" });
  const root = host.attachShadow({ mode: "closed" });
  const accent = snapshot.theme.accent?.[0] ?? "#3b82ff";
  host.style.setProperty("--accent", accent);
  host.style.setProperty("--on-accent", light(accent) ? "#111" : "#fff");
  host.style.setProperty("--bg", snapshot.theme.background?.[1] ?? "#2c2f33");
  host.style.setProperty("--field", snapshot.theme.background?.[2] ?? "#40444b");

  const before = document.activeElement as HTMLElement | null;
  const close = () => {
    host.remove();
    document.removeEventListener("keydown", onKey, true);
    before?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);

  // Look
  const nameInput = el("input", { type: "text", maxLength: 40, value: draft.name ?? "", ariaLabel: t.name });
  const logoImage = el("img", { alt: "" });
  const logoError = el("p", { className: "error" });
  const showDraft = () => {
    const theme = snapshot.themes.find((x) => x.id === draft.theme);
    nameInput.placeholder = theme?.name ?? "BSM+";
    const logo = draft.logo ?? theme?.logo;
    logoImage.hidden = !logo;
    if (logo) logoImage.src = logo;
    themeButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === draft.theme)));
  };
  const themeButtons = snapshot.themes.map((theme) => {
    const bg = theme.background ?? ["#202225", "#2c2f33", "#40444b"];
    const dots = (theme.accent ?? ["#3b82ff", "#ff4444"]).map((color) => {
      const dot = el("i");
      dot.style.background = color;
      return dot;
    });
    const swatch = el("div", { className: "swatch" }, ...dots);
    swatch.style.background = `linear-gradient(90deg, ${bg[0]} 50%, ${bg[1]} 50%)`;
    const button = el("button", { className: "theme", onclick: () => { draft.theme = theme.id; showDraft(); } }, swatch, el("b", {}, theme.label));
    button.dataset.id = theme.id;
    return button;
  });
  const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/svg+xml", hidden: true });
  file.onchange = () => {
    const picked = file.files?.[0];
    logoError.textContent = "";
    if (!picked) return;
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(picked.type) || picked.size > 2 * 1024 * 1024) {
      logoError.textContent = t.logoBad;
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { draft.logo = String(reader.result); showDraft(); };
    reader.readAsDataURL(picked);
  };

  // Updates
  const updates = el("div");
  const showUpdates = () => {
    const { loader, managed } = ipcRenderer.sendSync(CHANNEL.snapshot) as Snapshot;
    const ask = (request: unknown) => ipcRenderer.invoke(CHANNEL.request, request);
    updates.replaceChildren(
      el("p", {}, t.version(snapshot.bsmVersion, snapshot.modVersion)),
      ...([
        loader.ready && el("div", { className: "box" }, el("p", {}, t.ready(loader.ready)),
          el("button", { onclick: () => ask({ action: "restart" }) }, t.restart)),
        loader.bad && loader.bad.version !== snapshot.bsmVersion && el("div", { className: "box" },
          el("p", {}, t.bad(loader.bad.version)),
          el("div", { className: "row" },
            el("button", { onclick: () => ask({ action: "try", version: loader.bad!.version }) }, t.tryAgain),
            loader.bad.kind !== "manual" && el("button", { onclick: () => ipcRenderer.invoke(CHANNEL.report) }, t.report))),
        managed
          ? el("button", { onclick: async (e: Event) => {
              const button = e.currentTarget as HTMLButtonElement;
              await ask({ action: "check" });
              button.replaceWith(el("p", {}, t.checking));
              const timer = setInterval(() => {
                if (!host.isConnected) return clearInterval(timer);
                const now = (ipcRenderer.sendSync(CHANNEL.snapshot) as Snapshot).loader;
                if (now.ready && now.ready !== loader.ready) {
                  clearInterval(timer);
                  showUpdates();
                }
              }, 1000);
            } }, t.check)
          : el("p", {}, t.unmanaged),
      ] as Child[]).filter((x): x is Node => !!x),
    );
  };

  // Reports
  const auto = el("input", { type: "checkbox", checked: draft.autoReport, onchange: () => { draft.autoReport = auto.checked; } });
  const tokenArea = el("div");
  const showToken = (hasToken: boolean, error = "") => {
    const input = el("input", { type: "password", autocomplete: "off", ariaLabel: t.token, placeholder: "ghp_..." });
    const store = async (value: string) => {
      const ok = await ipcRenderer.invoke(CHANNEL.token, value);
      showToken(ok ? value !== "" : hasToken, ok ? "" : t.tokenBad);
    };
    tokenArea.replaceChildren(...(!snapshot.canStoreToken
      ? [el("p", {}, t.noKeyring)]
      : hasToken
        ? [el("div", { className: "row" }, el("p", {}, t.tokenSaved), el("button", { onclick: () => store("") }, t.remove))]
        : [el("div", { className: "row" }, input, el("button", { onclick: () => store(input.value) }, t.save)),
           el("p", { className: "error" }, error),
           el("p", {}, t.tokenHelp, " https://github.com/settings/tokens/new?scopes=public_repo")]));
  };

  const apply = async () => {
    draft.name = nameInput.value.trim() || null;
    await ipcRenderer.invoke(CHANNEL.save, draft);
    location.reload();
  };

  const panel = el("div", { className: "panel", role: "dialog", ariaModal: "true", ariaLabel: "BSM+" },
    el("header", {}, el("h1", {}, "BSM+"), el("button", { onclick: close }, t.close)),
    el("h2", {}, t.look),
    el("div", { className: "themes" }, ...themeButtons),
    el("div", { className: "row" }, el("span", {}, t.name), nameInput),
    el("div", { className: "row" }, el("span", {}, t.logo), logoImage, file,
      el("button", { onclick: () => file.click() }, t.choose),
      el("button", { onclick: () => { draft.logo = null; showDraft(); } }, t.reset)),
    logoError,
    el("button", { onclick: () => ipcRenderer.invoke(CHANNEL.openThemes) }, t.themes),
    el("h2", {}, t.updates), updates,
    el("h2", {}, t.reports),
    el("label", { className: "row" }, auto, t.auto),
    el("p", {}, t.autoHelp), tokenArea,
    el("footer", {}, el("p", {}, t.reload), el("button", { className: "main", onclick: apply }, t.apply)));

  const back = el("div", { className: "back" }, panel);
  back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
  root.append(el("style", {}, CSS), back);
  document.body.append(host);
  showDraft();
  showUpdates();
  showToken(snapshot.hasToken);
  nameInput.focus({ preventScroll: true });
}
