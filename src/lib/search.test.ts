import { describe, expect, it } from "vitest";
import {
  goRow,
  matchesAllTerms,
  mergeAccounts,
  normalize,
  rank,
  relevance,
  type SearchRow,
  searchTerms,
  selectiveSearchTerms,
} from "./search";

const row = (id: string): SearchRow => ({
  id,
  kind: "account",
  href: `/${id}`,
  title: id,
  meta: null,
  imageUrl: null,
  round: true,
});

describe("relevance", () => {
  it("orders exact, prefix, word, contains, then description matches", () => {
    expect(relevance("forest", "Forest")).toBe(5);
    expect(relevance("forest", "Forest restoration")).toBe(4);
    expect(relevance("forest", "Kenya forest corridor")).toBe(3);
    expect(relevance("forest", "Rainforests")).toBe(2);
    expect(relevance("forest", "Mangroves", "Next to the forest")).toBe(1);
    expect(relevance("forest", "Mangroves", "Coastline")).toBe(0);
  });

  it("folds accents and case", () => {
    expect(normalize("  Bioacústico  Sur ")).toBe("bioacustico sur");
    expect(relevance("bioacustico", "Bioacústico")).toBe(5);
  });

  it("matches multi-word queries across punctuation and stop words", () => {
    expect(searchTerms("Regeneration, Equity, and Justice")).toEqual([
      "regeneration",
      "equity",
      "justice",
    ]);
    expect(selectiveSearchTerms("Regeneration, Equity, and Justice", 3)).toEqual([
      "regeneration",
      "justice",
      "equity",
    ]);
    expect(
      matchesAllTerms("Regeneration, Equity, and Justice", "Regeneration, Equity, and Justice"),
    ).toBe(true);
    expect(
      matchesAllTerms("Regeneration Equity Justice", "Regeneration, Equity, and Justice"),
    ).toBe(true);
    expect(
      matchesAllTerms("Regeneration, Equity, and Justice", "Palingen Social Regeneration"),
    ).toBe(false);
    expect(
      relevance("Regeneration, Equity, and Justice", "Regeneration, Equity, and Justice"),
    ).toBe(5);
    expect(relevance("Regeneration Equity Justice", "Regeneration, Equity, and Justice")).toBe(2);
    expect(relevance("Regeneration Equity Justice", "REJ", "Regeneration, Equity & Justice")).toBe(
      1,
    );
  });
});

describe("rank", () => {
  it("puts the best match first and keeps newest-first among equals", () => {
    const items = ["Old rainforest", "Forest", "New rainforest", "Unrelated"];
    expect(rank("forest", items, (t) => ({ primary: t }))).toEqual([
      "Forest",
      "Old rainforest",
      "New rainforest",
      "Unrelated",
    ]);
  });
});

describe("mergeAccounts", () => {
  it("lists Certified accounts first and Bluesky ones only once", () => {
    const merged = mergeAccounts(
      [row("a"), row("b")],
      [
        { ...row("b-bsky"), did: "did:b" },
        { ...row("c"), did: "did:c" },
      ],
      new Set(["did:a", "did:b"]),
    );
    expect(merged.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
});

describe("goRow", () => {
  it("leads a handle, a DID, a record address and a Certified link to their pages", () => {
    expect(goRow("@maearth.com")?.href).toBe("/maearth.com");
    expect(goRow("did:plc:abc123")?.href).toBe("/did:plc:abc123");
    expect(goRow("at://did:plc:abc123/org.hypercerts.claim.activity/3k2a")?.href).toBe(
      "/did:plc:abc123/activity/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/project/3k2a")?.href).toBe(
      "/maearth.com/project/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/badge/3k2a")?.href).toBe(
      "/maearth.com/badge/3k2a",
    );
    expect(goRow("https://certified.app/maearth.com/lists/3k2a")?.href).toBe(
      "/maearth.com/lists/3k2a",
    );
    expect(goRow("at://did:plc:abc123/app.certified.badge.definition/3k2a")?.href).toBe(
      "/did:plc:abc123/badge/3k2a",
    );
  });

  it("leaves plain words alone", () => {
    expect(goRow("forest")).toBeNull();
    expect(goRow("solar power")).toBeNull();
  });

  it("never returns protocol-relative hrefs for URLs with extra leading slashes", () => {
    expect(goRow("https://certified.app//evil.com")?.href).toBe("/evil.com");
    expect(goRow("https://certified.app//evil.com/project/3k2a")?.href).toBe(
      "/evil.com/project/3k2a",
    );
    expect(goRow("https://certified.app//did:plc:abc123")?.href).toBe("/did:plc:abc123");
  });
});
