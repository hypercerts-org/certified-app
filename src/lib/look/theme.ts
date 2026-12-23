// Theme mode (light | dark | system) and visual look persistence for the
// Certified theme (`data-hc-mode` and `data-hc-look`). Server-safe so
// `src/app/layout.tsx` can inline `THEME_INIT_SCRIPT` without pulling a client
// chunk into the root shell.

import { LOOK_STORAGE_KEY, NON_DEFAULT_LOOK_IDS } from "@/lib/look/look-data";

export type ThemeMode = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "certified-theme-mode";
export const SIDEBAR_STORAGE_KEY = "certified-sidebar-collapsed";

/** Runs synchronously before first paint to prevent a mode, look, or sidebar flash. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage,r=document.documentElement;var m=s.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var dark=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(dark)r.setAttribute("data-hc-mode","dark");else r.removeAttribute("data-hc-mode");var l=s.getItem(${JSON.stringify(LOOK_STORAGE_KEY)});var looks=${JSON.stringify(NON_DEFAULT_LOOK_IDS)};if(l&&looks.indexOf(l)>-1)r.setAttribute("data-hc-look",l);else r.removeAttribute("data-hc-look");if(s.getItem(${JSON.stringify(SIDEBAR_STORAGE_KEY)})==="1")r.setAttribute("data-sidebar-collapsed","true");}catch(e){}})();`;

export function parseThemeMode(raw: string | null): ThemeMode {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "light";
}
