import { describe, expect, it, vi } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getIndexedEndorsementsOf, getItemsByUris } from "./lists";
import { buildBadgeAwardView, CID } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

describe("list queries", () => {
  it("batches award URIs and preserves list order, duplicates and gaps despite API sort order", async () => {
    const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;
    const [a, b, gone] = ["a", "b", "gone"].map(
      (key): AtUri => `at://${did}/app.certified.badge.award/${key}`,
    );
    const batches: string[][] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".getActors")) return Response.json({ actors: [] });
      expect(url.pathname).toMatch(/\.listBadgeAwards$/);
      batches.push(url.searchParams.getAll("uris"));
      return Response.json({
        badgeAwards: [b, a].map((uri) =>
          buildBadgeAwardView(uri, {
            subject: did,
            badgeUri: `at://${did}/app.certified.badge.definition/one`,
          }),
        ),
      });
    });

    const items = await getItemsByUris([a, gone, b, a]);
    expect(batches).toEqual([[a, gone, b]]);
    expect(items.map(({ uri, kind }) => [uri, kind])).toEqual([
      [a, "badge"],
      [gone, "missing"],
      [b, "badge"],
      [a, "badge"],
    ]);
  });

  // The answer is cached for everyone: an outage must not be kept as "these items are gone".
  it("fails rather than calling endorsements missing when their lookup fails", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "Down" }, { status: 503 }));
    await expect(
      getItemsByUris(["at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.certified.badge.award/a"]),
    ).rejects.toThrow();
  });

  it("treats unauthorized badge awards as missing rather than misclassifying them as endorsements (#341)", async () => {
    const issuer = "did:plc:attacker1111111111111111" as const;
    const allowed = "did:plc:trusted11111111111111111" as const;
    const forged = `at://${issuer}/app.certified.badge.award/forged` as const;
    const closed = `at://${issuer}/app.certified.badge.award/closed` as const;
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".getActors")) return Response.json({ actors: [] });
      return Response.json({
        badgeAwards: [
          buildBadgeAwardView(forged, {
            subject: allowed,
            badgeUri: `at://${allowed}/app.certified.badge.definition/restricted`,
            badge: { allowedIssuers: [{ $type: "app.certified.defs#did", did: allowed }] },
          }),
          buildBadgeAwardView(closed, {
            subject: allowed,
            badgeUri: `at://${allowed}/app.certified.badge.definition/closed`,
            badge: { allowedIssuers: [] },
          }),
        ],
      });
    });

    const items = await getItemsByUris([forged, closed]);
    expect(items.map(({ uri, kind }) => [uri, kind])).toEqual([
      [forged, "missing"],
      [closed, "missing"],
    ]);
  });

  it("finds an actor's plain endorsements across many accounts in one batch request", async () => {
    const actor = "did:plc:actor111111111111111111111" as const;
    const [a, b, c] = ["a", "b", "c"].map((key): Did => `did:plc:${key.repeat(24)}`);
    const award = (key: string, subject: string, title: string) =>
      buildBadgeAwardView(`at://${actor}/app.certified.badge.award/${key}`, {
        subject,
        badgeUri: `at://${actor}/app.certified.badge.definition/d`,
        badge: { title },
      });
    const requests: URLSearchParams[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.searchParams);
      return Response.json({
        badgeAwards: [
          award("a1", a, "Endorsement"),
          award("b1", b, "Mentor"),
          award("c1", c, "Endorsement"),
        ],
      });
    });

    const found = await getIndexedEndorsementsOf(actor, [a, b, c]);
    expect([...found]).toEqual([
      [a, { uri: `at://${actor}/app.certified.badge.award/a1`, cid: CID }],
      [c, { uri: `at://${actor}/app.certified.badge.award/c1`, cid: CID }],
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0].getAll("subjects")).toEqual([a, b, c]);
    expect(requests[0].getAll("authors")).toEqual([actor]);
  });

  it("falls back to per-subject lookups only for unresolved subjects when the batch page is truncated", async () => {
    const actor = "did:plc:actor111111111111111111111" as const;
    const [a, b, c] = ["a", "b", "c"].map((key): Did => `did:plc:${key.repeat(24)}`);
    const award = (key: string, subject: string, title: string) =>
      buildBadgeAwardView(`at://${actor}/app.certified.badge.award/${key}`, {
        subject,
        badgeUri: `at://${actor}/app.certified.badge.definition/d`,
        badge: { title },
      });
    const requests: URLSearchParams[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.searchParams);
      if (url.searchParams.getAll("subjects").length > 1) {
        return Response.json({
          badgeAwards: [
            award("a1", a, "Endorsement"),
            award("b1", b, "Mentor"),
            award("c1", c, "Endorsement"),
          ],
          cursor: "next",
        });
      }
      return Response.json({ badgeAwards: [] });
    });

    await getIndexedEndorsementsOf(actor, [a, b, c]);
    expect(requests.map((params) => params.getAll("subjects"))).toEqual([[a, b, c], [b]]);
  });
});
