import { describe, expect, it } from "vitest";
import { DEFAULT_LOOK, isLookId, LOOKS, parseLookId } from "@/lib/look/look-data";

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
});
