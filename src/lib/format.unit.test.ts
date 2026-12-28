import { describe, expect, it } from "vitest";
import {
  endorsementLine,
  formatCount,
  humanize,
  isCoordinates,
  isPlusCode,
  nameOf,
  plural,
  profileFacts,
} from "./format";

describe("plural and formatCount", () => {
  it("uses the singular only for exactly one", () => {
    expect(plural(1, "item", "items")).toBe("item");
    expect(plural(0, "item", "items")).toBe("items");
    expect(plural(2, "item", "items")).toBe("items");
  });

  it("groups a count and names it when given the nouns", () => {
    expect(formatCount(1234)).toBe("1,234");
    expect(formatCount(1, "holder", "holders")).toBe("1 holder");
    expect(formatCount(1234, "holder", "holders")).toBe("1,234 holders");
  });
});

describe("nameOf", () => {
  it("prefers the profile display name, falls back to @handle when displayName is the DID, then DID", () => {
    const did = "did:plc:alice123";
    expect(nameOf({ displayName: "Alice", handle: "alice.example", did })).toBe("Alice");
    expect(nameOf({ displayName: did, handle: "alice.example", did })).toBe("@alice.example");
    expect(nameOf({ displayName: did, handle: null, did })).toBe(did);
  });
});

describe("endorsementLine", () => {
  it("joins badge and note when present and returns undefined when both are absent", () => {
    expect(endorsementLine({ badge: "Steward", note: "Great work" })).toBe("Steward · Great work");
    expect(endorsementLine({ badge: "Steward", note: null })).toBe("Steward");
    expect(endorsementLine({ badge: null, note: "Great work" })).toBe("Great work");
    expect(endorsementLine({ badge: null, note: null })).toBeUndefined();
  });
});

describe("humanize", () => {
  it("turns snake_case and kebab-case tokens into readable labels without mangling acronyms", () => {
    expect(humanize("climate_action")).toBe("Climate action");
    expect(humanize("public-goods")).toBe("Public goods");
    expect(humanize("  soil__health--lab  ")).toBe("Soil health lab");
    expect(humanize("CO2_offset")).toBe("CO2 offset");
    expect(humanize("   ")).toBe("");
  });
});

describe("profileFacts", () => {
  const base = {
    isOrganization: false,
    organizationTypes: [],
    foundedLabel: null,
    pronouns: null,
    joinedLabel: null,
  };

  it("gives an organization's types and founding month", () => {
    expect(
      profileFacts({
        ...base,
        isOrganization: true,
        organizationTypes: ["nonprofit", "cooperative"],
        foundedLabel: "May 2019",
        joinedLabel: "May 2026",
      }),
    ).toEqual(["Nonprofit, Cooperative", "Founded May 2019"]);
  });

  it("gives a person's pronouns and joining month", () => {
    expect(profileFacts({ ...base, pronouns: "she/her", joinedLabel: "May 2026" })).toEqual([
      "she/her",
      "Joined May 2026",
    ]);
  });

  it("leaves out what the account doesn't have", () => {
    expect(profileFacts({ ...base, isOrganization: true })).toEqual([]);
  });
});

describe("isCoordinates", () => {
  it("recognizes a bare latitude, longitude pair", () => {
    expect(isCoordinates("21.077998152138537, 72.7273001497478")).toBe(true);
    expect(isCoordinates("-41.2,175.5")).toBe(true);
  });

  it("leaves place names alone, numbers in them included", () => {
    expect(isCoordinates("Martinborough 5783, New Zealand")).toBe(false);
    expect(isCoordinates("Delaware, United States")).toBe(false);
  });
});

describe("isPlusCode", () => {
  it("recognizes Open Location Codes", () => {
    expect(isPlusCode("8FVC9G8F+6X")).toBe(true);
    expect(isPlusCode(" 9G8F+6X ")).toBe(true);
  });

  it("leaves place names alone", () => {
    expect(isPlusCode("Nairobi, Kenya")).toBe(false);
    expect(isPlusCode("Mangaroa + Hutt Valley")).toBe(false);
  });
});
