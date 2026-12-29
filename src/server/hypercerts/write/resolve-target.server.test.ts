import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDid: vi.fn(),
}));

vi.mock("@/server/external/identity", () => ({
  getDid: (...args: unknown[]) => mocks.getDid(...args),
}));

import { parseTarget, resolveAccountDid, resolveAwardSubject } from "./resolve-target";

const ALICE_DID = "did:plc:alice111111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getDid.mockImplementation(async (handle: string) =>
    handle === "alice.bsky.social" ? ALICE_DID : null,
  );
});

describe("parseTarget", () => {
  it("parses handles, @handles, DIDs, and AT-URIs", () => {
    expect(parseTarget("@alice.bsky.social")).toEqual({
      kind: "handle",
      handle: "alice.bsky.social",
    });
    expect(parseTarget("maearth.com")).toEqual({ kind: "handle", handle: "maearth.com" });
    expect(parseTarget(ALICE_DID)).toEqual({
      kind: "did",
      did: ALICE_DID,
    });
    expect(parseTarget("at://did:plc:abc/org.hypercerts.claim.activity/3k2a")).toEqual({
      kind: "uri",
      uri: "at://did:plc:abc/org.hypercerts.claim.activity/3k2a",
    });
  });

  it("parses Certified profile, project, activity, badge, and list URLs", () => {
    expect(parseTarget("https://certified.app/alice.bsky.social")).toEqual({
      kind: "handle",
      handle: "alice.bsky.social",
    });
    expect(parseTarget("https://certified.app/did:plc:abc/project/3k2a")).toEqual({
      kind: "record-path",
      actor: "did:plc:abc",
      segment: "project",
      collection: "org.hypercerts.collection",
      rkey: "3k2a",
    });
    expect(parseTarget("https://certified.app/alice.bsky.social/activity/3k2b")).toEqual({
      kind: "record-path",
      actor: "alice.bsky.social",
      segment: "activity",
      collection: "org.hypercerts.claim.activity",
      rkey: "3k2b",
    });
    expect(parseTarget("https://certified.app/alice.bsky.social/badge/b1")).toEqual({
      kind: "record-path",
      actor: "alice.bsky.social",
      segment: "badge",
      collection: "app.certified.badge.definition",
      rkey: "b1",
    });
    expect(parseTarget("https://certified.app/alice.bsky.social/lists/l1")).toEqual({
      kind: "record-path",
      actor: "alice.bsky.social",
      segment: "lists",
      collection: "org.hypercerts.collection",
      rkey: "l1",
    });
  });

  it("rejects reserved app paths, overlong values, and malformed inputs", () => {
    expect(parseTarget("https://certified.app/explore")).toBeNull();
    expect(parseTarget("https://certified.app/workspace")).toBeNull();
    expect(parseTarget("https://certified.app/%E0%A4%A")).toBeNull();
    expect(parseTarget("not a handle")).toBeNull();
    expect(parseTarget("at://bad-uri")).toBeNull();
    expect(parseTarget("a".repeat(1_025))).toBeNull();
  });
});

describe("resolveAccountDid and resolveAwardSubject", () => {
  it("resolves handles, DIDs, AT-URIs, and Certified URLs to account DIDs or record URIs", async () => {
    expect(await resolveAccountDid("@alice.bsky.social")).toBe(ALICE_DID);
    expect(await resolveAccountDid(ALICE_DID)).toBe(ALICE_DID);
    expect(
      await resolveAccountDid("https://certified.app/alice.bsky.social/project/r1"),
    ).toBeNull();

    expect(await resolveAwardSubject("https://certified.app/alice.bsky.social/project/r1")).toEqual(
      {
        uri: `at://${ALICE_DID}/org.hypercerts.collection/r1`,
      },
    );
    expect(await resolveAwardSubject("@alice.bsky.social")).toEqual({ did: ALICE_DID });
    expect(
      await resolveAwardSubject("at://did:plc:abc/org.hypercerts.claim.activity/3k2a"),
    ).toEqual({
      uri: "at://did:plc:abc/org.hypercerts.claim.activity/3k2a",
    });
    expect(await resolveAwardSubject("@unknown.example")).toBeNull();
  });

  // Group members, badge issuers, and award subjects are accounts: plc or web.
  it("rejects non-account DID methods such as did:key", async () => {
    const didKey = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
    expect(await resolveAccountDid(didKey)).toBeNull();
    expect(await resolveAwardSubject(didKey)).toBeNull();
    expect(mocks.getDid).not.toHaveBeenCalled();
  });
});
