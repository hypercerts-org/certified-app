// Theme mode (light | dark | system) and visual look persistence for the
// Certified theme (`data-hc-mode` and `data-hc-look`). Server-safe so
// `src/app/layout.tsx` can inline `THEME_INIT_SCRIPT` without pulling a client
// chunk into the root shell.

import { LOOK_STORAGE_KEY, NON_DEFAULT_LOOK_IDS } from "@/lib/look/look-data";
import { CUSTOM_LOOKS_STORAGE_KEY, CUSTOM_TOKEN_ALLOWLIST } from "@/lib/look/spec";

export type ThemeMode = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "certified-theme-mode";
export const SIDEBAR_STORAGE_KEY = "certified-sidebar-collapsed";

/**
 * Runs synchronously before first paint to prevent a mode, built-in look,
 * custom look, or sidebar flash. Custom looks apply strictly allowlisted
 * CSS custom properties via CSSOM (`setProperty`), never raw `<style>` tags.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage,r=document.documentElement;var m=s.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var dark=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(dark)r.setAttribute("data-hc-mode","dark");else r.removeAttribute("data-hc-mode");var l=s.getItem(${JSON.stringify(LOOK_STORAGE_KEY)});var looks=${JSON.stringify(NON_DEFAULT_LOOK_IDS)};if(l&&looks.indexOf(l)>-1){r.setAttribute("data-hc-look",l);}else if(l&&/^custom-[0-9a-f]{8}$/.test(l)){var raw=s.getItem(${JSON.stringify(CUSTOM_LOOKS_STORAGE_KEY)});var list=raw?JSON.parse(raw):null;var found=null;if(Array.isArray(list)){for(var i=0;i<list.length;i++){if(list[i]&&list[i].id===l){found=list[i];break;}}}var bag=found&&found.tokens&&(dark?found.tokens.dark:found.tokens.light);if(bag&&typeof bag==="object"){var allow=${JSON.stringify(CUSTOM_TOKEN_ALLOWLIST)};var applied=0;for(var j=0;j<allow.length;j++){var k=allow[j];var v=Object.prototype.hasOwnProperty.call(bag,k)?bag[k]:null;if(typeof v==="string"&&v.length>0&&v.length<=240&&!/[;{}\\n\\r\\\\<>]/.test(v)){if(v.toLowerCase().indexOf("url(")>-1&&!(k==="--look-ornament-mask"&&/^url\\("\\/assets\\/ornaments\\/[a-z]+\\.svg"\\)$/.test(v)))continue;r.style.setProperty(k,v);applied++;}}if(applied>0)r.setAttribute("data-hc-look",l);else r.removeAttribute("data-hc-look");}else{r.removeAttribute("data-hc-look");}}else{r.removeAttribute("data-hc-look");}if(s.getItem(${JSON.stringify(SIDEBAR_STORAGE_KEY)})==="1")r.setAttribute("data-sidebar-collapsed","true");}catch(e){}})();`;

export function parseThemeMode(raw: string | null): ThemeMode {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "light";
}
