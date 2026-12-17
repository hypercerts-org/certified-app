import { afterEach, expect, it, vi } from "vitest";
import { getActor } from "./actors";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it("loads an organization by verified handle in one call even without a profile", async () => {
  const actor = {
    did: "did:plc:org",
    handle: "green.example",
    organization: { record: { legalName: "Green Trust" } },
  };
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    return Response.json({ actor });
  });
  expect(await getActor("green.example")).toMatchObject({
    handle: actor.handle,
    did: actor.did,
    displayName: "Green Trust",
    hasProfile: false,
    isOrganization: true,
  });
  expect(requests.map((url) => url.pathname + url.search)).toEqual([
    "/xrpc/app.certified.actor.getActor?actor=green.example",
  ]);
});

it("treats unresolved handles as absent but does not cache configuration errors as missing accounts", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: "HandleResolutionFailed", message: "unknown" }, { status: 400 }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: "script_error", message: "runtime error: HandleResolutionFailed: unknown" },
          { status: 500 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: "HandleResolverConfigError", message: "bad origin" },
          { status: 500 },
        ),
      ),
  );
  expect(await getActor("unknown.example")).toBeNull();
  expect(await getActor("missing.example")).toBeNull();
  await expect(getActor("green.example")).rejects.toMatchObject({
    error: "HandleResolverConfigError",
  });
});
