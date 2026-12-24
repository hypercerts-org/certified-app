// Theme mode (light | dark | system) and visual look persistence for the
// Certified theme (`data-hc-mode` and `data-hc-look`). Server-safe so
// `src/app/layout.tsx` can inline `THEME_INIT_SCRIPT` without pulling a client
// chunk into the root shell.

import { LOOK_STORAGE_KEY, NON_DEFAULT_LOOK_IDS } from "@/lib/look/look-data";
import { CUSTOM_LOOKS_STORAGE_KEY } from "@/lib/look/spec";
import {
  ALLOWED_FONT_VALUES_LIST,
  ALLOWED_ORNAMENT_MASKS_LIST,
  CUSTOM_TOKEN_ALLOWLIST,
  MAX_TOKEN_VALUE_LEN,
} from "@/lib/look/token-guard";

export type ThemeMode = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "certified-theme-mode";
export const SIDEBAR_STORAGE_KEY = "certified-sidebar-collapsed";

function safeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Runs synchronously before first paint to prevent a mode, built-in look,
 * custom look, or sidebar flash. Custom looks apply strictly allowlisted
 * CSS custom properties via CSSOM (`setProperty`), never raw `<style>` tags.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage,r=document.documentElement;var m=s.getItem(${safeScriptJson(THEME_STORAGE_KEY)});var dark=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(dark)r.setAttribute("data-hc-mode","dark");else r.removeAttribute("data-hc-mode");var l=s.getItem(${safeScriptJson(LOOK_STORAGE_KEY)});var looks=${safeScriptJson(NON_DEFAULT_LOOK_IDS)};if(l&&looks.indexOf(l)>-1){r.setAttribute("data-hc-look",l);}else if(l&&/^custom-[0-9a-f]{8}$/.test(l)){var raw=s.getItem(${safeScriptJson(CUSTOM_LOOKS_STORAGE_KEY)});var list=raw?JSON.parse(raw):null;var found=null;if(Array.isArray(list)){for(var i=0;i<list.length;i++){if(list[i]&&list[i].id===l){found=list[i];break;}}}var bag=found&&found.tokens&&(dark?found.tokens.dark:found.tokens.light);if(bag&&typeof bag==="object"){var allow=${safeScriptJson(CUSTOM_TOKEN_ALLOWLIST)};var fonts=${safeScriptJson(ALLOWED_FONT_VALUES_LIST)};var masks=${safeScriptJson(ALLOWED_ORNAMENT_MASKS_LIST)};var badFn=/\\b(?:url|image-set|image|cross-fade|src|expression)\\s*\\(/i;var applied=0;for(var j=0;j<allow.length;j++){var k=allow[j];var v=Object.prototype.hasOwnProperty.call(bag,k)?bag[k]:null;if(typeof v!=="string"||v.length===0||v.length>${MAX_TOKEN_VALUE_LEN}||/[;{}\\n\\r\\\\<>]/.test(v))continue;if(k==="--look-ornament-mask"){if(masks.indexOf(v)===-1)continue;}else if(k==="--hc-font-display"||k==="--hc-font-body"||k==="--hc-font-mono"||k==="--look-font-numeral"||k==="--look-font-label"){if(fonts.indexOf(v)===-1)continue;}else if(badFn.test(v)){continue;}r.style.setProperty(k,v);applied++;}if(applied>0)r.setAttribute("data-hc-look",l);else r.removeAttribute("data-hc-look");}else{r.removeAttribute("data-hc-look");}}else{r.removeAttribute("data-hc-look");}if(s.getItem(${safeScriptJson(SIDEBAR_STORAGE_KEY)})==="1")r.setAttribute("data-sidebar-collapsed","true");}catch(e){}})();`;

export function parseThemeMode(raw: string | null): ThemeMode {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "light";
}
