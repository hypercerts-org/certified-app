import { describe, expect, it } from "vitest";
import { fitsList, isListType, itemKey, itemUrisOf } from "./lists";

const at = (collection: string) => `at://did:plc:abc/${collection}/r1`;

describe("isListType", () => {
  it("recognizes typed list collection types and rejects projects or prototype keys", () => {
    for (const type of [
      "list:certs",
      "list:projects",
      "list:accounts",
      "list:endorsements",
      "list:badges",
    ]) {
      expect(isListType(type), type).toBe(true);
    }
    for (const other of ["project", "list:other", "toString", "__proto__", null, undefined]) {
      expect(isListType(other)).toBe(false);
    }
  });
});

describe("fitsList", () => {
  it("takes only what each kind of list holds", () => {
    expect(fitsList("list:certs", at("org.hypercerts.claim.activity"), {})).toBe(true);
    expect(fitsList("list:certs", at("org.hypercerts.collection"), { type: "project" })).toBe(
      false,
    );
    expect(fitsList("list:projects", at("org.hypercerts.collection"), { type: "project" })).toBe(
      true,
    );
    expect(fitsList("list:projects", at("org.hypercerts.claim.activity"), {})).toBe(false);
    expect(fitsList("list:accounts", at("app.certified.actor.profile"), null)).toBe(true);
    expect(fitsList("list:accounts", at("app.bsky.actor.profile"), null)).toBe(true);
    expect(fitsList("list:endorsements", at("app.certified.badge.award"), {})).toBe(true);
    expect(fitsList("list:endorsements", at("app.certified.actor.profile"), null)).toBe(false);
    expect(fitsList("list:badges", at("app.certified.badge.award"), {})).toBe(true);
    expect(fitsList("list:badges", at("app.certified.badge.definition"), {})).toBe(false);
  });

  it("keeps other lists out of a projects list", () => {
    expect(fitsList("list:projects", at("org.hypercerts.collection"), { type: "list:certs" })).toBe(
      false,
    );
  });

  it("lets a list type it doesn't know take anything", () => {
    expect(fitsList("list:other", at("org.hypercerts.claim.activity"), {})).toBe(true);
  });
});

describe("itemUrisOf and itemKey", () => {
  it("extracts valid item URIs while skipping malformed entries", () => {
    const uri = at("org.hypercerts.claim.activity");
    expect(
      itemUrisOf({
        items: [{ itemIdentifier: { uri } }, { itemIdentifier: {} }, null, "bad"],
      }),
    ).toEqual([uri]);
    expect(itemUrisOf({})).toEqual([]);
    expect(itemKey({ uri })).toBe(uri);
  });
});
