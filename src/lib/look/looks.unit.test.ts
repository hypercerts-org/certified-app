import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOOK,
  isLookId,
  LOOKS,
  NON_DEFAULT_LOOK_IDS,
  parseLookId,
} from "@/lib/look/look-data";

describe("look-data", () => {
  it("recognizes every built-in look id and rejects arbitrary values", () => {
    for (const look of LOOKS) {
      expect(isLookId(look.id)).toBe(true);
      expect(parseLookId(look.id)).toBe(look.id);
    }

    for (const invalid of ["unknown", "", '"><script>alert(1)</script>', null, undefined, 42]) {
      expect(isLookId(invalid)).toBe(false);
    }
    expect(parseLookId("unknown")).toBe(DEFAULT_LOOK);
    expect(parseLookId("")).toBe(DEFAULT_LOOK);
    expect(parseLookId(null)).toBe(DEFAULT_LOOK);
  });

  it("maintains unique registry entries and excludes the default look from non-default ids", () => {
    const ids = LOOKS.map((look) => look.id);
    expect(new Set(ids).size).toBe(LOOKS.length);
    expect(ids).toContain(DEFAULT_LOOK);
    expect(NON_DEFAULT_LOOK_IDS).not.toContain(DEFAULT_LOOK);
    expect(NON_DEFAULT_LOOK_IDS).toEqual(ids.filter((id) => id !== DEFAULT_LOOK));
    for (const look of LOOKS) {
      expect(look.name.trim().length).toBeGreaterThan(0);
      expect(look.description.trim().length).toBeGreaterThan(0);
    }
  });
});
