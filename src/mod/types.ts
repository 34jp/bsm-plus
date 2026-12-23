import type { State } from "../shared.ts";

/** One file in themes/. Everything except id and label is optional. */
export interface Theme {
  id: string;
  label: string;
  /** name in the title bar */
  name?: string;
  /** file next to the theme, or a data: URL */
  logo?: string;
  /** BSManager's two accent colors */
  accent?: [string, string];
  /** dark surfaces, from the outside to the inside */
  background?: [string, string, string];
  /** extra CSS for BSManager */
  css?: string;
}

export interface Settings {
  theme: string;
  /** null = take it from the theme */
  name: string | null;
  logo: string | null;
  autoReport: boolean;
}

export interface Snapshot {
  settings: Settings;
  themes: Theme[];
  theme: Theme;
  name: string;
  logo: string | null;
  css: string;
  hasToken: boolean;
  canStoreToken: boolean;
  modVersion: string;
  bsmVersion: string;
  loader: State;
  managed: boolean;
}

export const CHANNEL = {
  snapshot: "bsm-plus:snapshot",
  save: "bsm-plus:save",
  token: "bsm-plus:token",
  health: "bsm-plus:health",
  icon: "bsm-plus:icon",
  request: "bsm-plus:request",
  report: "bsm-plus:report",
  openThemes: "bsm-plus:open-themes",
} as const;
