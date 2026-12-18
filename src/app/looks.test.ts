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
 * forbidden below so semantic record categories stay consistent.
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

/**
 * Semantic provenance, status, spacing, and motion tokens that presets must
 * never override (enforces `docs/design-system.md` & `README.md`).
 */
const FORBIDDEN_TOKEN_PATTERNS = [
  /^--accent-(pine|ochre|terracotta|indigo)/,
  /^--hc-status-/,
  /^--space-/,
  /^--rhythm-/,
  /^--motion-/,
];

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

function parseColorRgb(color: string, backdropHex?: string): [number, number, number] {
  const clean = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(clean);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba =
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[\s,]\s*(\d+(?:\.\d+)?)\s*[\s,]\s*(\d+(?:\.\d+)?)(?:\s*[/,]\s*(\d*(?:\.\d+)?))?\s*\)$/i.exec(
      clean,
    );
  if (rgba) {
    const fg: [number, number, number] = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
    const alpha = rgba[4] !== undefined ? Number(rgba[4]) : 1;
    if (alpha >= 1 || !backdropHex) return fg;
    const bg = parseColorRgb(backdropHex);
    return [
      Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
      Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
      Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
    ];
  }
  throw new Error(`Expected #RRGGBB or rgb() color, got "${color}"`);
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fg: string, bg: string, backdrop?: string): number {
  const l1 = relativeLuminance(parseColorRgb(fg, backdrop));
  const l2 = relativeLuminance(parseColorRgb(bg, backdrop));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function certifiedBaseBlocks() {
  const toolkitLight = parseBlock(TOOLKIT_CERTIFIED_CSS, '[data-hc-theme="certified"]');
  const toolkitDark = parseBlock(
    TOOLKIT_CERTIFIED_CSS,
    '[data-hc-theme="certified"][data-hc-mode="dark"]',
  );
  const globalsLight = parseBlock(GLOBALS_CSS, '[data-hc-theme="certified"]');
  const globalsDark = parseBlock(GLOBALS_CSS, '[data-hc-theme="certified"][data-hc-mode="dark"]');
  return { toolkitLight, toolkitDark, globalsLight, globalsDark };
}

function certifiedBaseTokens(mode: "light" | "dark"): Record<string, string> {
  const { toolkitLight, toolkitDark, globalsLight, globalsDark } = certifiedBaseBlocks();
  return mode === "dark"
    ? { ...toolkitLight, ...globalsLight, ...toolkitDark, ...globalsDark }
    : { ...toolkitLight, ...globalsLight };
}

function looksCssBlocksFor(id: string, mode: "light" | "dark", attr = "data-hc-look") {
  const rules = parseRules(LOOKS_CSS);
  const shared: Record<string, string> = {};
  const modeOwn: Record<string, string> = {};

  for (const rule of rules) {
    if (!rule.selector.includes(`[${attr}="${id}"]`)) continue;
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
  it("contains only :root / [data-hc-look-preview] token blocks and respects the token allowlist", () => {
    const rules = parseRules(LOOKS_CSS);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      for (const s of splitTopLevelCommas(rule.selector)) {
        expect(
          ALLOWED_LOOK_SELECTOR.test(s),
          `Unexpected non-token selector in looks.css: ${s}`,
        ).toBe(true);
      }
      expect(rule.allProperties.length, `Empty block: ${rule.selector}`).toBeGreaterThan(0);
      for (const prop of rule.allProperties) {
        expect(
          prop.startsWith("--"),
          `Non-custom property "${prop}" in looks.css (${rule.selector})`,
        ).toBe(true);
        for (const forbidden of FORBIDDEN_TOKEN_PATTERNS) {
          expect(
            forbidden.test(prop),
            `Forbidden token "${prop}" overridden in looks.css (${rule.selector})`,
          ).toBe(false);
        }
      }
    }
  });

  it("resets every custom property overridden by looks.css in Certified's base theme (light & dark preview parity)", () => {
    const { toolkitLight, toolkitDark, globalsLight, globalsDark } = certifiedBaseBlocks();
    const certifiedLight = { ...toolkitLight, ...globalsLight };
    const certifiedDarkOwn = { ...toolkitDark, ...globalsDark };

    const allLookTokens = new Set<string>();
    const darkPresetTokens = new Set<string>();
    for (const rule of parseRules(LOOKS_CSS)) {
      const isDark =
        rule.selector.includes('[data-hc-mode="dark"]') &&
        !rule.selector.includes(':not([data-hc-mode="dark"])');
      for (const token of Object.keys(rule.declarations)) {
        allLookTokens.add(token);
        if (isDark) darkPresetTokens.add(token);
      }
    }

    for (const token of allLookTokens) {
      expect(
        certifiedLight[token],
        `${token} overridden in looks.css must have a base reset in [data-hc-theme="certified"]`,
      ).toBeDefined();
    }

    // Non-tautological dark parity: any token overridden in a preset's dark
    // block must reset cleanly on a Certified dark preview tile — either via
    // an explicit dark declaration in Certified, or via a `var(...)` / neutral
    // `--look-*` base rule in `[data-hc-theme="certified"]`.
    for (const token of darkPresetTokens) {
      const hasDarkOwn = certifiedDarkOwn[token] !== undefined;
      const baseValue = certifiedLight[token] ?? "";
      const derivesOrResetsInBase =
        baseValue.includes("var(") ||
        baseValue === "none" ||
        baseValue === "auto" ||
        baseValue === "transparent" ||
        token.startsWith("--look-");
      expect(
        hasDarkOwn || derivesOrResetsInBase,
        `${token} overridden in a dark preset must reset in Certified dark mode`,
      ).toBe(true);
    }
  });

  it.each(NON_DEFAULT_LOOK_IDS)(
    "%s declares every required light & dark token and mirrors shared + mode rules on preview tiles",
    (id) => {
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

      // Shared blocks (including grouped `:is(...)` geometry rules) must match
      // 1:1 between `:root[data-hc-look]` and `[data-hc-look-preview]`.
      const pageShared = looksCssBlocksFor(id, "light", "data-hc-look").shared;
      const previewShared = looksCssBlocksFor(id, "light", "data-hc-look-preview").shared;
      expect(previewShared, `${id} shared preview tokens must match page tokens`).toEqual(
        pageShared,
      );
      expect(pageShared["--hc-font-display"], `${id} shared --hc-font-display`).toBeDefined();
      expect(pageShared["--look-ornament-mask"], `${id} shared --look-ornament-mask`).toBeDefined();
    },
  );

  it.each(LOOKS.map((l) => l.id))(
    "%s meets WCAG AA contrast across tray, page, panel, subtle, and solid button states in both modes",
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
          "--hc-fill-subtle",
        ] as const) {
          const backdrop = tokens["--hc-surface-panel"];
          for (const text of [
            "--hc-text-ink",
            "--hc-text-body",
            "--hc-text-muted",
            "--hc-text-accent",
          ] as const) {
            expect(
              contrastRatio(tokens[text], tokens[surface], backdrop),
              `${id} ${mode}: ${text} on ${surface}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
          expect(
            contrastRatio(tokens["--hc-focus-ring"], tokens[surface], backdrop),
            `${id} ${mode}: --hc-focus-ring on ${surface}`,
          ).toBeGreaterThanOrEqual(3);
        }

        expect(
          contrastRatio(tokens["--hc-text-on-fill"], tokens["--hc-fill-solid"]),
          `${id} ${mode}: --hc-text-on-fill on --hc-fill-solid`,
        ).toBeGreaterThanOrEqual(4.5);

        expect(
          contrastRatio(tokens["--hc-text-on-fill"], tokens["--hc-fill-solid-hover"]),
          `${id} ${mode}: --hc-text-on-fill on --hc-fill-solid-hover`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
