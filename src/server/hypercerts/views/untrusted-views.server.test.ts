// Deterministic property & adversarial fuzz tests for server-only view field
// formatters (`src/server/hypercerts/views/fields.ts`). Uses a pure seeded
// Mulberry32 PRNG so failures are 100% reproducible.

import { describe, expect, it } from "vitest";
import { formatDate, formatMonth, formatValue, isoDate } from "./fields";

function createRng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const string = (alphabet: string, maxLen: number) => {
    const len = int(0, maxLen);
    let out = "";
    for (let i = 0; i < len; i++) out += alphabet[Math.floor(next() * alphabet.length)];
    return out;
  };
  return { int, pick, string };
}

const ADVERSARIAL_DATES: readonly (string | null | undefined)[] = [
  null,
  undefined,
  "",
  "   ",
  "not-a-date",
  "toString",
  "__proto__",
  "constructor",
  "valueOf",
  "0000-00-00",
  "0000-01-01",
  "-000001-01-01",
  "2026-02-31",
  "2026-13-45T99:99:99Z",
  "999999-01-01",
  "+275760-09-13T00:00:00.000Z",
  "+275760-09-14T00:00:00.000Z",
  "-271821-04-20T00:00:00.000Z",
  "-271821-04-19T00:00:00.000Z",
  "Infinity",
  "NaN",
  "9".repeat(400),
  "\u00002026-01-01",
  "\u202e2026-01-01",
  "2026-06-15T12:00:00.000Z",
  "2026-06-15",
  "2026-06",
  "2026",
];

const ADVERSARIAL_NUMERIC_VALUES: readonly string[] = [
  "0",
  "-0",
  "1250.5",
  "-1250.5",
  "9".repeat(400),
  `-${"9".repeat(400)}`,
  `0.${"0".repeat(400)}1`,
  `${"9".repeat(308)}.${"9".repeat(100)}`,
  `${"1".repeat(309)}`,
  "1e309",
  "-1e309",
  "1e-400",
  "000000000000000000000001",
];

const ADVERSARIAL_TEXT_VALUES: readonly string[] = [
  "",
  "   ",
  "toString",
  "__proto__",
  "constructor",
  "valueOf",
  "NaN",
  "Infinity",
  "-Infinity",
  "javascript:alert(1)",
  "\u0000\r\n\u202e",
  "123abc",
  "1,234.56",
  "--123",
  "1.2.3",
  "a".repeat(20_000),
];

describe("untrusted input fuzzing: views/fields", () => {
  it("formatDate, formatMonth, and isoDate never throw or produce Invalid Date / NaN", () => {
    const rng = createRng(0xda7e0001);
    const alphabet = "0123456789-:TZ+. abc\u0000\u202e";

    const inputs: (string | null | undefined)[] = [...ADVERSARIAL_DATES];
    for (let i = 0; i < 400; i++) {
      inputs.push(rng.string(alphabet, 40));
    }

    for (const input of inputs) {
      const formattedDate = formatDate(input);
      if (formattedDate !== null) {
        expect(formattedDate.length).toBeGreaterThan(0);
        expect(formattedDate).not.toContain("Invalid");
        expect(formattedDate).not.toContain("NaN");
      }

      const formattedMonth = formatMonth(input);
      if (formattedMonth !== null) {
        expect(formattedMonth.length).toBeGreaterThan(0);
        expect(formattedMonth).not.toContain("Invalid");
        expect(formattedMonth).not.toContain("NaN");
      }

      const iso = isoDate(input);
      if (iso !== null) {
        expect(iso.length).toBeGreaterThan(0);
        expect(iso).not.toContain("Invalid");
        expect(iso).not.toContain("NaN");
      }
    }
  });

  it("formatValue never throws and never turns huge numeric strings into Infinity, ∞, or NaN", () => {
    const rng = createRng(0x0000f00d);

    for (const value of ADVERSARIAL_NUMERIC_VALUES) {
      const out = formatValue(value);
      expect(typeof out).toBe("string");
      expect(out).not.toContain("Infinity");
      expect(out).not.toContain("∞");
      expect(out).not.toContain("NaN");
    }

    for (const value of ADVERSARIAL_TEXT_VALUES) {
      const out = formatValue(value);
      expect(typeof out).toBe("string");
      expect(out).toBe(value.trim());
    }

    // Fuzzed numeric strings of varying magnitude (1..450 digits, optional sign and decimal)
    const digits = "0123456789";
    for (let i = 0; i < 300; i++) {
      const sign = rng.pick(["", "-"]);
      const whole = rng.string(digits, rng.int(1, 450)) || "0";
      const frac = rng.pick(["", `.${rng.string(digits, rng.int(1, 30)) || "0"}`]);
      const out = formatValue(`${sign}${whole}${frac}`);
      expect(out).not.toContain("Infinity");
      expect(out).not.toContain("∞");
      expect(out).not.toContain("NaN");
    }

    // Fuzzed arbitrary strings never throw
    const arbitrary = "0123456789.-+eE, \t\n\u0000\u202eabcInfinityNaN";
    for (let i = 0; i < 300; i++) {
      expect(typeof formatValue(rng.string(arbitrary, 60))).toBe("string");
    }
  });
});
