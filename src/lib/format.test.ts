import { describe, expect, it } from "vitest";
import {
  formatCount,
  formatCurrency,
  isCoordinates,
  isPlusCode,
  plural,
  profileFacts,
} from "./format";

describe("formatCurrency", () => {
  it("preserves significant digits for sub-unit compact token and fiat values", () => {
    expect(formatCurrency(0.04, "ETH", { compact: true })).toBe("0.04 ETH");
    expect(formatCurrency(0.05, "USD", { compact: true })).toBe("$0.05");
    expect(formatCurrency(0, "ETH", { compact: true })).toBe("0 ETH");
  });
});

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

describe("profileFacts", () => {
  const base = {
    isOrganization: false,
    organizationTypes: [],
    foundedDate: null,
    pronouns: null,
    joined: null,
  };

  it("gives an organization's types and founding month", () => {
    expect(
      profileFacts({
        ...base,
        isOrganization: true,
        organizationTypes: ["nonprofit", "cooperative"],
        foundedDate: "May 2019",
        joined: "May 2026",
      }),
    ).toEqual(["Nonprofit, Cooperative", "Founded May 2019"]);
  });

  it("gives a person's pronouns and joining month", () => {
    expect(profileFacts({ ...base, pronouns: "she/her", joined: "May 2026" })).toEqual([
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
