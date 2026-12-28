import { afterEach, expect, it, vi } from "vitest";
import { actorCards, getActor, getUnlisted } from "./actors";
import { actorView } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it("loads an organization by verified handle in one call even without a profile", async () => {
  const actor = {
    ...actorView("did:plc:org", { organization: { legalName: "Green Trust" } }),
    handle: "green.example",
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

it("rejects handles when getActor returns handle.invalid or a mismatched handle (F31)", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          actor: { ...actorView("did:plc:victim", { profile: {} }), handle: "handle.invalid" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          actor: { ...actorView("did:plc:victim", { profile: {} }), handle: "victim.bsky.social" },
        }),
      ),
  );
  expect(await getActor("borrowed.example")).toBeNull();
  expect(await getActor("borrowed.example")).toBeNull();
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

it("drops malformed DIDs before calling getActors and soft-fails when a batch throws (F4, F35, F45)", async () => {
  const validDid = "did:plc:valid1111111111111111111";
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    requests.push(url);
    return Response.json({
      actors: [actorView(validDid, { profile: { displayName: "Valid" } })],
    });
  });

  const cards = await actorCards([validDid, "did:plc:bad:", "not-a-did", ""], false);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.searchParams.getAll("actors")).toEqual([validDid]);
  expect(cards.get(validDid)?.displayName).toBe("Valid");

  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "InternalServerError" }, { status: 500 }),
  );
  const failed = await actorCards([validDid], false);
  expect(failed.size).toBe(0);
  expect(errorSpy).toHaveBeenCalled();
  errorSpy.mockRestore();
});

it("tells which accounts are organizations that asked not to be listed", async () => {
  const [hidden, listed, person] = ["did:plc:hidden", "did:plc:listed", "did:plc:person"];
  vi.stubGlobal("fetch", async (url: URL) => {
    expect(url.searchParams.getAll("actors")).toEqual([hidden, listed, person]);
    return Response.json({
      actors: [
        actorView(hidden, { organization: { visibility: "unlisted" } }),
        actorView(listed, { organization: { visibility: "public" } }),
        actorView(person, { profile: {} }),
      ],
    });
  });
  expect(await getUnlisted([hidden, listed, person])).toEqual([hidden]);
});
