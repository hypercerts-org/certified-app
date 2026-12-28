import { afterEach, expect, it, vi } from "vitest";
import { getIndexedEndorsementsOf, getItemsByUris } from "./lists";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it("batches award URIs and preserves list order, duplicates and gaps despite API sort order", async () => {
  const did = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
  const [a, b, gone] = ["a", "b", "gone"].map(
    (key) => `at://${did}/app.certified.badge.award/${key}`,
  );
  const batches: string[][] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith(".getActors")) return Response.json({ actors: [] });
    expect(url.pathname).toMatch(/\.listBadgeAwards$/);
    batches.push(url.searchParams.getAll("uris"));
    return Response.json({
      badgeAwards: [b, a].map((uri) => ({
        uri,
        author: { did },
        record: { subject: { did } },
        badge: {
          did,
          uri: `at://${did}/app.certified.badge.definition/one`,
          record: { title: "Friend" },
        },
      })),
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

it("treats unauthorized badge awards as missing rather than misclassifying them as endorsements (#341)", async () => {
  const issuer = "did:plc:attacker1111111111111111";
  const allowed = "did:plc:trusted11111111111111111";
  const forged = `at://${issuer}/app.certified.badge.award/forged`;
  const closed = `at://${issuer}/app.certified.badge.award/closed`;
  vi.stubGlobal("fetch", async (url: URL) => {
    if (url.pathname.endsWith(".getActors")) return Response.json({ actors: [] });
    return Response.json({
      badgeAwards: [
        {
          uri: forged,
          author: { did: issuer },
          record: { subject: { did: allowed } },
          badge: {
            did: allowed,
            uri: `at://${allowed}/app.certified.badge.definition/restricted`,
            record: { title: "Restricted", allowedIssuers: [{ did: allowed }] },
          },
        },
        {
          uri: closed,
          author: { did: issuer },
          record: { subject: { did: allowed } },
          badge: {
            did: allowed,
            uri: `at://${allowed}/app.certified.badge.definition/closed`,
            record: { title: "Closed", allowedIssuers: [] },
          },
        },
      ],
    });
  });
  const items = await getItemsByUris([forged, closed]);
  expect(items.map(({ uri, kind }) => [uri, kind])).toEqual([
    [forged, "missing"],
    [closed, "missing"],
  ]);
});

it("finds an actor's plain endorsements of many accounts in one request, asking one at a time only past its page", async () => {
  const actor = "did:plc:actor111111111111111111111";
  const [a, b, c] = ["a", "b", "c"].map((key) => `did:plc:${key.repeat(24)}`);
  const award = (key: string, subject: { did: string }, title: string) => ({
    uri: `at://${actor}/app.certified.badge.award/${key}`,
    cid: `bafy${key}`,
    author: { did: actor },
    record: { subject },
    badge: { did: actor, uri: `at://${actor}/app.certified.badge.definition/d`, record: { title } },
  });
  const requests: URLSearchParams[] = [];
  const stub = (cursor?: string) =>
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.searchParams);
      if (url.searchParams.getAll("subjects").length > 1) {
        return Response.json({
          badgeAwards: [
            award("a1", { did: a }, "Endorsement"),
            award("b1", { did: b }, "Mentor"),
            award("c1", { did: c }, "Endorsement"),
          ],
          cursor,
        });
      }
      return Response.json({ badgeAwards: [] });
    });

  stub();
  const found = await getIndexedEndorsementsOf(actor, [a, b, c]);
  expect([...found]).toEqual([
    [a, { uri: `at://${actor}/app.certified.badge.award/a1`, cid: "bafya1" }],
    [c, { uri: `at://${actor}/app.certified.badge.award/c1`, cid: "bafyc1" }],
  ]);
  expect(requests).toHaveLength(1);
  expect(requests[0].getAll("subjects")).toEqual([a, b, c]);
  expect(requests[0].getAll("authors")).toEqual([actor]);

  requests.length = 0;
  stub("next");
  await getIndexedEndorsementsOf(actor, [a, b, c]);
  expect(requests.map((params) => params.getAll("subjects"))).toEqual([[a, b, c], [b]]);
});
