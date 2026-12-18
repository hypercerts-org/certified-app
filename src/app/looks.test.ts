import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, LOOKS, NON_DEFAULT_LOOK_IDS } from "@/lib/look/look-data";

const LOOKS_CSS = readFileSync(join(__dirname, "looks.css"), "utf8");
const GLOBALS_CSS = readFileSync(join(__dirname, "globals.css"), "utf8");
const TOOLKIT_CERTIFIED_CSS = readFileSync(
  join(process.cwd(), "node_modules/@hypercerts-org/ui-react/themes/certified/theme.css"),
  "utf8",
);

/**
 * Tokens every non-default preset must explicitly declare in BOTH its light
 * and dark blocks (checked directly on the preset, not inherited from base).
 * Provenance accents (`--accent-pine`/`ochre`/`terracotta`/`indigo`) are
 * intentionally excluded so semantic record categories stay consistent.
 */
const REQUIRED_MODE_TOKENS = [
  "--hc-surface-tray",
  "--hc-surface-page",
  "--hc-surface-panel",
  "--hc-surface-tint",
  "--hc-surface-warm",
  "--hc-fill-subtle",
  "--hc-fill-disabled",
  "--fill-hover",
  "--hc-line-faint",
  "--hc-line-hairline",
  "--hc-line-strong",
  "--hc-text-ink",
  "--hc-text-body",
  "--hc-text-muted",
  "--hc-text-accent",
  "--hc-text-on-fill",
  "--hc-fill-solid",
  "--hc-fill-solid-hover",
  "--hc-focus-ring",
  "--hc-selection-bg",
  "--hc-selection-fg",
  "--accent-mineral",
  "--look-dossier-bg",
  "--look-ornament-color",
  "--look-tab-indicator-color",
  "--look-nav-active-bg",
  "--look-nav-active-fg",
  "--look-nav-active-shadow",
] as const;

type CssRule = {
  selector: string;
  declarations: Record<string, string>;
  allProperties: string[];
};

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function splitTopLevelCommas(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts.filter(Boolean);
}

function parseRules(css: string): CssRule[] {
  const cleaned = stripComments(css).replace(/@import\s+[^;]+;/g, "");
  const rules: CssRule[] = [];
  for (const match of cleaned.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selector = match[1].trim().replace(/\s+/g, " ");
    const declarations: Record<string, string> = {};
    const allProperties: string[] = [];
    for (const decl of match[2].matchAll(/([a-zA-Z_-][\w-]*)\s*:\s*([^;]+);/g)) {
      allProperties.push(decl[1]);
      if (decl[1].startsWith("--")) {
        declarations[decl[1]] = decl[2].trim().replace(/\s+/g, " ");
      }
    }
    rules.push({ selector, declarations, allProperties });
  }
  return rules;
}

/**
 * Only token-scoping attribute selectors on `:root` or a preview container are
 * allowed in `looks.css` (no descendant combinators, class names, IDs, or tags).
 */
const ALLOWED_LOOK_SELECTOR =
  /^(?::root)?\[data-hc-theme="certified"\](?:\[data-hc-(?:look|look-preview|mode)="[a-z0-9-]+"\]|:not\(\[data-hc-mode="dark"\]\)|:is\(\s*\[data-hc-(?:look|look-preview)="[a-z0-9-]+"\]\s*(?:,\s*\[data-hc-(?:look|look-preview)="[a-z0-9-]+"\]\s*)*\))+$/;

function parseBlock(css: string, exactSelector: string): Record<string, string> {
  const normalized = exactSelector.trim().replace(/\s+/g, " ");
  const found = parseRules(css).find((rule) => rule.selector === normalized);
  if (!found) throw new Error(`Missing CSS block for selector: ${exactSelector}`);
  return found.declarations;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim();
  const m = /^#([0-9a-f]{6})$/i.exec(clean);
  if (!m) throw new Error(`Expected #RRGGBB color, got "${hex}"`);
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function certifiedBaseTokens(mode: "light" | "dark"): Record<string, string> {
  const toolkitLight = parseBlock(TOOLKIT_CERTIFIED_CSS, '[data-hc-theme="certified"]');
  const toolkitDark = parseBlock(
    TOOLKIT_CERTIFIED_CSS,
    '[data-hc-theme="certified"][data-hc-mode="dark"]',
  );
  const globalsLight = parseBlock(GLOBALS_CSS, '[data-hc-theme="certified"]');
  const globalsDark = parseBlock(GLOBALS_CSS, '[data-hc-theme="certified"][data-hc-mode="dark"]');
  return mode === "dark"
    ? { ...toolkitLight, ...globalsLight, ...toolkitDark, ...globalsDark }
    : { ...toolkitLight, ...globalsLight };
}

function looksCssBlocksFor(id: string, mode: "light" | "dark") {
  const rules = parseRules(LOOKS_CSS);
  const shared: Record<string, string> = {};
  const modeOwn: Record<string, string> = {};

  for (const rule of rules) {
    const matchesLook = rule.selector.includes(`[data-hc-look="${id}"]`);
    if (!matchesLook) continue;
    const isLight = rule.selector.includes(':not([data-hc-mode="dark"])');
    const isDark = rule.selector.includes('[data-hc-mode="dark"]') && !isLight;
    if (!isLight && !isDark) {
      Object.assign(shared, rule.declarations);
    } else if ((mode === "light" && isLight) || (mode === "dark" && isDark)) {
      Object.assign(modeOwn, rule.declarations);
    }
  }
  return { shared, modeOwn };
}

describe("built-in looks (looks.css)", () => {
  it("contains only :root / [data-hc-look-preview] token blocks (no component-class rules)", () => {
    const rules = parseRules(LOOKS_CSS);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      for (const s of splitTopLevelCommas(rule.selector)) {
        expect(
          ALLOWED_LOOK_SELECTOR.test(s),
          `Unexpected non-token selector in looks.css: ${s}`,
        ).toBe(true);
      }
      // Every declaration inside looks.css must be a CSS custom property (`--*`).
      expect(rule.allProperties.length, `Empty block: ${rule.selector}`).toBeGreaterThan(0);
      for (const prop of rule.allProperties) {
        expect(
          prop.startsWith("--"),
          `Non-custom property "${prop}" in looks.css (${rule.selector})`,
        ).toBe(true);
      }
    }
  });

  it("resets every custom property overridden by looks.css in Certified's base theme (preview parity)", () => {
    const certifiedLight = certifiedBaseTokens("light");
    const certifiedDark = certifiedBaseTokens("dark");
    const allLookTokens = new Set<string>();
    for (const rule of parseRules(LOOKS_CSS)) {
      for (const token of Object.keys(rule.declarations)) {
        allLookTokens.add(token);
      }
    }
    for (const token of allLookTokens) {
      expect(
        certifiedLight[token],
        `${token} overridden in looks.css must have a light reset in [data-hc-theme="certified"]`,
      ).toBeDefined();
      expect(
        certifiedDark[token],
        `${token} overridden in looks.css must have a dark reset in [data-hc-theme="certified"]`,
      ).toBeDefined();
    }
  });

  it.each(NON_DEFAULT_LOOK_IDS)(
    "%s declares every required light & dark token directly with matching preview selectors",
    (id) => {
      // Exact light/dark blocks must pair :root with [data-hc-look-preview] so tiles stay faithful.
      const lightOwn = parseBlock(
        LOOKS_CSS,
        `:root[data-hc-theme="certified"][data-hc-look="${id}"]:not([data-hc-mode="dark"]), [data-hc-theme="certified"][data-hc-look-preview="${id}"]:not([data-hc-mode="dark"])`,
      );
      const darkOwn = parseBlock(
        LOOKS_CSS,
        `:root[data-hc-theme="certified"][data-hc-look="${id}"][data-hc-mode="dark"], [data-hc-theme="certified"][data-hc-look-preview="${id}"][data-hc-mode="dark"]`,
      );

      for (const token of REQUIRED_MODE_TOKENS) {
        expect(lightOwn[token], `${id} light missing ${token}`).toBeDefined();
        expect(darkOwn[token], `${id} dark missing ${token}`).toBeDefined();
      }

      // Shared blocks (including grouped :is(...) geometry rules) must include a display font & ornament mask.
      const { shared } = looksCssBlocksFor(id, "light");
      expect(shared["--hc-font-display"], `${id} shared --hc-font-display`).toBeDefined();
      expect(shared["--look-ornament-mask"], `${id} shared --look-ornament-mask`).toBeDefined();
    },
  );

  it.each(LOOKS.map((l) => l.id))(
    "%s meets WCAG AA contrast across tray, page, and panel in both light and dark modes",
    (id) => {
      for (const mode of ["light", "dark"] as const) {
        const base = certifiedBaseTokens(mode);
        const tokens =
          id === DEFAULT_LOOK
            ? base
            : (() => {
                const { shared, modeOwn } = looksCssBlocksFor(id, mode);
                return { ...base, ...shared, ...modeOwn };
              })();

        for (const surface of [
          "--hc-surface-tray",
          "--hc-surface-page",
          "--hc-surface-panel",
        ] as const) {
          for (const text of [
            "--hc-text-ink",
            "--hc-text-body",
            "--hc-text-muted",
            "--hc-text-accent",
          ] as const) {
            expect(
              contrastRatio(tokens[text], tokens[surface]),
              `${id} ${mode}: ${text} on ${surface}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
          expect(
            contrastRatio(tokens["--hc-focus-ring"], tokens[surface]),
            `${id} ${mode}: --hc-focus-ring on ${surface}`,
          ).toBeGreaterThanOrEqual(3);
        }

        expect(
          contrastRatio(tokens["--hc-text-on-fill"], tokens["--hc-fill-solid"]),
          `${id} ${mode}: --hc-text-on-fill on --hc-fill-solid`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
