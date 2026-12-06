import type { Look } from "./types";

export const LOOK_DEFAULT: Look = { bg: "simple", quality: "auto" };

export const ACCENTS: { id: string; name: string; light: string; dark: string }[] = [
  { id: "", name: "Theme", light: "#5A3FD6", dark: "#F2B84B" },
  { id: "emerald", name: "Emerald", light: "#16825B", dark: "#4FD1A0" },
  { id: "sapphire", name: "Sapphire", light: "#2459D6", dark: "#6CB8F0" },
  { id: "rose", name: "Rose", light: "#C23A62", dark: "#FF8FAB" },
  { id: "violet", name: "Violet", light: "#6D3FE0", dark: "#B4A2FF" },
  { id: "gold", name: "Gold", light: "#A86A06", dark: "#F2B84B" },
];

/** CSS that recolours the app with the chosen accent, in both themes. */
export function accentCss(id?: string) {
  const a = ACCENTS.find((x) => x.id === id && x.id);
  if (!a) return "";
  const L = `--accent:${a.light};--accent-soft:color-mix(in srgb, ${a.light} 13%, white);--accent-ink:#fff;`;
  const D = `--accent:${a.dark};--accent-soft:color-mix(in srgb, ${a.dark} 16%, #0A0D1E);--accent-ink:#0C0A14;`;
  return `:root{${L}}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${D}}}:root[data-theme="dark"]{${D}}`;
}

/** Opens the settings sheet from anywhere. */
export const openSettings = (tab?: "goals" | "look") => dispatchEvent(new CustomEvent("muhasaba:settings", { detail: tab }));
