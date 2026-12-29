import { describe, expect, it, vi } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { getItemsByUris } from "./lists";
import { getIndexedEndorsements, getIndexedEndorsementsOf } from "./social";
import { buildActorView, buildBadgeAwardView, buildCollectionView, CID } from "./test-views";

const getHandle = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/server/external/identity", () => ({ getHandle }));
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

describe("list queries", () => {
  it("reuses authors and record titles across a mixed list, looking up only missing accounts", async () => {
    const did = "did:web:author.test";
    const other = "did:web:other.test";
    const project = `at://${did}/org.hypercerts.collection/one` as const;
    const award = buildBadgeAwardView(`at://${did}/app.certified.badge.award/a`, {
      subject: did,
      badgeUri: `at://${did}/app.certified.badge.definition/d`,
    });
    const authors = { profile: { displayName: "Author" } };
    const lookups: string[][] = [];
    const titles: string[][] = [];
    getHandle.mockClear();
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".listCollections")) {
        titles.push(url.searchParams.getAll("uris"));
        return Response.json({
          collections: [buildCollectionView(project, { title: "Local" }, authors)],
        });
      }
      if (url.pathname.endsWith(".getActors")) {
        lookups.push(url.searchParams.getAll("actors"));
        return Response.json({ actors: [buildActorView(other, authors)] });
      }
      return Response.json({
        badgeAwards: [
          {
            ...award,
            record: {
              ...award.record,
              subject: { $type: "com.atproto.repo.strongRef", uri: project, cid: CID },
            },
          },
        ],
      });
    });
    const items = await getItemsByUris([
      award.uri,
      project,
      `at://${did}/app.certified.actor.profile/self`,
      `at://${other}/app.certified.actor.profile/self`,
      project,
    ]);
    expect(items.map((item) => item.kind)).toEqual([
      "badge",
      "project",
      "account",
      "account",
      "project",
    ]);
    expect(items[0]).toMatchObject({
      recipient: { kind: "record", title: "Local" },
      badge: { issuer: { displayName: "Author" } },
    });
    expect(lookups).toEqual([[other]]);
    expect(titles).toEqual([[project]]);
    expect(getHandle).toHaveBeenCalledTimes(2);
  });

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

  it("only shows resolved plain endorsements as endorsements", async () => {
    const subject = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
    const awards = [
      { title: " Endorsement ", badgeType: "endorsement" },
      { title: "Endorsement", badgeType: "certificate" },
      { title: " ", badgeType: "endorsement" },
      null,
    ].map((badge, index) => {
      const award = buildBadgeAwardView(`at://${subject}/app.certified.badge.award/${index}`, {
        subject,
        badgeUri: `at://${subject}/app.certified.badge.definition/d`,
        badge: badge ?? {},
      });
      return badge ? award : { ...award, badge: null };
    });
    vi.stubGlobal("fetch", async (url: URL) =>
      Response.json(url.pathname.endsWith(".getActors") ? { actors: [] } : { badgeAwards: awards }),
    );
    const items = await getItemsByUris(awards.map((award) => award.uri));
    expect(items.map((item) => item.kind)).toEqual(["endorsement", "badge", "missing", "missing"]);
  });

  it("finds an actor's plain endorsements across many accounts in one batch request", async () => {
    const actor = "did:plc:actor111111111111111111111" as const;
    const [a, b, c] = ["a", "b", "c"].map((key): Did => `did:plc:${key.repeat(24)}`);
    const award = (key: string, subject: string, title: string) =>
      buildBadgeAwardView(`at://${actor}/app.certified.badge.award/${key}`, {
        subject,
        badgeUri: `at://${actor}/app.certified.badge.definition/d`,
        badge: { title, badgeType: "endorsement" },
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

  it("keeps the same filters and first match across pages, stopping once everyone is found", async () => {
    const actor = "did:plc:actor111111111111111111111" as const;
    const [a, b, c] = ["a", "b", "c"].map((key): Did => `did:plc:${key.repeat(24)}`);
    const award = (key: string, subject: string, title: string) =>
      buildBadgeAwardView(`at://${actor}/app.certified.badge.award/${key}`, {
        subject,
        badgeUri: `at://${actor}/app.certified.badge.definition/d`,
        badge: { title, badgeType: "endorsement" },
      });
    const requests: URLSearchParams[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.searchParams);
      if (!url.searchParams.has("cursor")) {
        return Response.json({
          badgeAwards: [
            award("a1", a, "Endorsement"),
            award("b1", b, "Mentor"),
            award("c1", c, "Endorsement"),
          ],
          cursor: "next",
        });
      }
      return Response.json({
        badgeAwards: [award("a2", a, "Endorsement"), award("b2", b, "Endorsement")],
        cursor: "more",
      });
    });

    const found = await getIndexedEndorsementsOf(actor, [a, b, c]);
    expect(found.get(a)?.uri).toMatch(/\/a1$/);
    expect(found.get(b)?.uri).toMatch(/\/b2$/);
    expect(requests.map((params) => params.getAll("subjects"))).toEqual([
      [a, b, c],
      [a, b, c],
    ]);
    expect(requests[1].get("cursor")).toBe("next");
  });

  it("finds every copy for revocation even after the first page matched", async () => {
    const actor = "did:web:issuer.org";
    const subject = "did:web:subject.org";
    vi.stubGlobal("fetch", async (url: URL) => {
      const key = url.searchParams.get("cursor") ?? "first";
      return Response.json({
        badgeAwards: [
          buildBadgeAwardView(`at://${actor}/app.certified.badge.award/${key}`, {
            subject,
            badgeUri: `at://${actor}/app.certified.badge.definition/d`,
            badge: { badgeType: "endorsement", title: "Endorsement" },
          }),
        ],
        cursor: key === "first" ? "second" : undefined,
      });
    });
    expect(await getIndexedEndorsements(actor, subject)).toHaveLength(2);
  });

  it("stops an unresolved batch at five pages instead of issuing duplicate awards", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => Response.json({ badgeAwards: [], cursor: String(++calls) }));
    await expect(
      getIndexedEndorsementsOf("did:web:issuer.org", ["did:web:subject.org"]),
    ).rejects.toThrow(/Incomplete paged read/);
    expect(calls).toBe(5);
  });

  it("doesn't infer missing endorsements before a write when pagination stalls", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ badgeAwards: [], cursor: "same" }));
    await expect(
      getIndexedEndorsementsOf("did:web:issuer.org", ["did:web:subject.org"]),
    ).rejects.toThrow();
  });
});
