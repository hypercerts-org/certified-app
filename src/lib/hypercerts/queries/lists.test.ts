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
