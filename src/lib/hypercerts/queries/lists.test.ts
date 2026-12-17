import { afterEach, expect, it, vi } from "vitest";
import { resolveListItems } from "./lists";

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
  const items = await resolveListItems([a, gone, b, a]);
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
  const items = await resolveListItems([forged, closed]);
  expect(items.map(({ uri, kind }) => [uri, kind])).toEqual([
    [forged, "missing"],
    [closed, "missing"],
  ]);
});
