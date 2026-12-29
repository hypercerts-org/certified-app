import { buildMalformed } from "@test/malformed";
import { describe, expect, it, vi } from "vitest";
import { getActor, getActorCardsByDid, getUnlisted } from "./actors";
import { buildActorView } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));

describe("actor queries", () => {
  it("loads an organization by verified handle in one call even without a profile", async () => {
    const actor = {
      ...buildActorView("did:plc:org", { organization: { legalName: "Green Trust" } }),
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

  it("rejects handles when getActor returns handle.invalid or a mismatched handle", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            actor: {
              ...buildActorView("did:plc:victim", { profile: {} }),
              handle: "handle.invalid",
            },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            actor: {
              ...buildActorView("did:plc:victim", { profile: {} }),
              handle: "victim.bsky.social",
            },
          }),
        ),
    );

    expect(await getActor("borrowed.example")).toBeNull();
    expect(await getActor("borrowed.example")).toBeNull();
  });

  it("treats unresolved handles as absent but propagates resolver configuration errors", async () => {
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

  it("drops malformed DIDs before calling getActors", async () => {
    const validDid = "did:plc:valid1111111111111111111" as const;
    const requests: URL[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url);
      return Response.json({
        actors: [buildActorView(validDid, { profile: { displayName: "Valid" } })],
      });
    });

    const cards = await getActorCardsByDid(
      [validDid, "did:plc:bad:", buildMalformed("not-a-did"), buildMalformed("")],
      false,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.searchParams.getAll("actors")).toEqual([validDid]);
    expect(cards.get(validDid)?.displayName).toBe("Valid");
  });

  it("soft-fails and logs an error when a getActors batch throws", async () => {
    const validDid = "did:plc:valid1111111111111111111" as const;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "InternalServerError" }, { status: 500 }),
    );

    const cards = await getActorCardsByDid([validDid], false);
    expect(cards.size).toBe(0);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("identifies organizations that asked not to be listed", async () => {
    const [hidden, listed, person] = [
      "did:plc:hidden",
      "did:plc:listed",
      "did:plc:person",
    ] as const;
    vi.stubGlobal("fetch", async (url: URL) => {
      expect(url.searchParams.getAll("actors")).toEqual([hidden, listed, person]);
      return Response.json({
        actors: [
          buildActorView(hidden, { organization: { visibility: "unlisted" } }),
          buildActorView(listed, { organization: { visibility: "public" } }),
          buildActorView(person, { profile: {} }),
        ],
      });
    });

    expect(await getUnlisted([hidden, listed, person])).toEqual([hidden]);
  });
});
