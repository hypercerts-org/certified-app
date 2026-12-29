// Generates src/lib/generated/lexicon-limits.ts from @hypercerts-org/lexicon:
// every length, grapheme, item-count and blob limit in the record Lexicons.
// Forms take their limits from it instead of copying numbers, so a limit
// can't drift from the Lexicon (a list name once allowed 256 characters where
// the Lexicon allows 80). Fails when the file is out of date.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, UPDATING } from "./source";

const LEXICONS = join(ROOT, "node_modules/@hypercerts-org/lexicon/lexicons");
const OUTPUT = join(ROOT, "src/lib/generated/lexicon-limits.ts");

type Property = {
  type?: string;
  maxLength?: number;
  maxGraphemes?: number;
  accept?: string[];
  maxSize?: number;
  items?: Property;
};
type Definition = {
  record?: Definition;
  properties?: Record<string, Property>;
  required?: string[];
};

function lexiconFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? lexiconFiles(join(dir, entry.name))
      : entry.name.endsWith(".json")
        ? [join(dir, entry.name)]
        : [],
  );
}

function limitOf(property: Property, optional: boolean): Record<string, unknown> | null {
  const flag = optional ? { optional: true } : {};
  if (
    property.type === "string" &&
    (property.maxLength !== undefined || property.maxGraphemes !== undefined)
  ) {
    return {
      ...flag,
      ...(property.maxLength !== undefined ? { maxLength: property.maxLength } : {}),
      ...(property.maxGraphemes !== undefined ? { maxGraphemes: property.maxGraphemes } : {}),
    };
  }
  if (property.type === "blob") {
    return { ...flag, accept: property.accept ?? [], maxSize: property.maxSize ?? null };
  }
  if (property.type === "array" && property.maxLength !== undefined) {
    const items = property.items && limitOf(property.items, false);
    return { ...flag, maxItems: property.maxLength, ...(items ? { items } : {}) };
  }
  return null;
}

function render(): string {
  const { version } = JSON.parse(
    readFileSync(join(ROOT, "node_modules/@hypercerts-org/lexicon/package.json"), "utf8"),
  ) as { version: string };
  const limits: Record<string, Record<string, unknown>> = {};
  for (const file of lexiconFiles(LEXICONS)) {
    const lexicon = JSON.parse(readFileSync(file, "utf8")) as {
      id: string;
      defs: Record<string, Definition>;
    };
    for (const [name, definition] of Object.entries(lexicon.defs)) {
      const body = definition.record ?? definition;
      const fields: Record<string, unknown> = {};
      for (const [field, property] of Object.entries(body.properties ?? {})) {
        const limit = limitOf(property, !(body.required ?? []).includes(field));
        if (limit) fields[field] = limit;
      }
      if (Object.keys(fields).length > 0) {
        limits[name === "main" ? lexicon.id : `${lexicon.id}#${name}`] = fields;
      }
    }
  }
  const sorted = Object.fromEntries(Object.entries(limits).sort(([a], [b]) => a.localeCompare(b)));
  return [
    `// Generated from @hypercerts-org/lexicon ${version} by \`pnpm guardrails:update\`. Do not edit:`,
    "// guardrails/lexicon-limits.test.ts fails when it is out of date.",
    "",
    "/**",
    " * The limits of every record field that has one, by record (NSID) or",
    " * definition (NSID#name): `maxLength` (UTF-8 bytes) and `maxGraphemes` for",
    " * strings, `accept` and `maxSize` for blobs, `maxItems` for arrays and `items`",
    " * for the limits of each one. `optional` marks a field the record may leave out.",
    " */",
    `export const lexiconLimits = ${JSON.stringify(sorted, null, 2)} as const;`,
    "",
  ].join("\n");
}

describe("lexicon limits", { timeout: 30_000 }, () => {
  it.runIf(UPDATING)("writes src/lib/generated/lexicon-limits.ts", () => {
    writeFileSync(OUTPUT, render());
  });

  it.skipIf(UPDATING)("are generated from the installed @hypercerts-org/lexicon", () => {
    const current = (() => {
      try {
        return readFileSync(OUTPUT, "utf8");
      } catch {
        return "";
      }
    })();
    expect(
      current === render(),
      "src/lib/generated/lexicon-limits.ts is out of date with @hypercerts-org/lexicon: run `pnpm guardrails:update`.",
    ).toBe(true);
  });
});
