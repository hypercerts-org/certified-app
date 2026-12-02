import { describe, expect, it } from "vitest";
import {
  emailAddress,
  holderQuery,
  imageUrl,
  locationBlobCid,
  permittedIssuers,
  plainLocation,
  safeUrl,
  toActorCard,
  toActorDetail,
  toBadgeDetail,
} from "./views";

// Records are written by anyone, so a URL in one is untrusted. These guard
// what reaches an href or an <img src>.
describe("safeUrl", () => {
  it("keeps http and https links", () => {
    expect(safeUrl("https://hypercerts.org")).toBe("https://hypercerts.org");
    expect(safeUrl("http://example.org/a")).toBe("http://example.org/a");
  });

  it("drops script, data and other schemes, and non-URLs", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,<b>x</b>")).toBeNull();
    expect(safeUrl("ftp://example.org")).toBeNull();
    expect(safeUrl("hypercerts.org")).toBeNull();
    expect(safeUrl(42)).toBeNull();
  });

  it("allows only https when asked, for what browsers load on their own", () => {
    expect(safeUrl("http://tracker.example/x.gif", true)).toBeNull();
    expect(safeUrl("https://img.example/x.png", true)).toBe("https://img.example/x.png");
  });
});

describe("imageUrl", () => {
  const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
  const cid = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

  it("never loads an image given as a URL over plain http", () => {
    const image = { $type: "org.hypercerts.defs#uri", uri: "http://tracker.example/x.gif" };
    expect(imageUrl(did, image, "card")).toBeNull();
  });

  it("reads CIDs from $link, DAG-JSON '/', and parsed CID instances", () => {
    const expected = `https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${cid}@jpeg`;
    expect(imageUrl(did, { image: { ref: { $link: cid } } }, "thumbnail")).toBe(expected);
    expect(imageUrl(did, { image: { ref: { "/": cid } } }, "thumbnail")).toBe(expected);
    expect(imageUrl(did, { image: { ref: { toString: () => cid } } }, "thumbnail")).toBe(expected);
  });

  it("exposes a full-size avatar URL alongside the 128px thumbnail on ActorDetail", () => {
    const detail = toActorDetail({
      did,
      profile: {
        uri: `at://${did}/app.certified.actor.profile/self`,
        cid,
        did,
        indexedAt: null,
        record: {
          $type: "app.certified.actor.profile",
          createdAt: "2026-06-01T00:00:00.000Z",
          displayName: "Alice",
          avatar: {
            $type: "org.hypercerts.defs#smallImage",
            image: { ref: { toString: () => cid } },
          },
        },
      },
      organization: null,
    } as unknown as Parameters<typeof toActorDetail>[0]);
    expect(detail.avatarUrl).toBe(
      `https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${cid}@jpeg`,
    );
    expect(detail.avatarFullUrl).toBe(`https://cdn.bsky.app/img/avatar/plain/${did}/${cid}@jpeg`);
  });
});

// Cached actor/project helpers return plain JSON so CID prototypes aren't lost across "use cache".
describe("plainLocation", () => {
  const cid = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

  it("flattens a CID instance in a location blob into a plain JSON string ref", () => {
    const raw = {
      name: "Stockholm, Sweden",
      locationType: "geojson-point",
      location: {
        $type: "org.hypercerts.defs#smallBlob",
        blob: { ref: { toString: () => cid } },
      },
    };
    const roundTripped = JSON.parse(JSON.stringify(plainLocation(raw)));
    expect(locationBlobCid(roundTripped)).toBe(cid);
  });
});

// A public email becomes a mailto: link, so only a plain address passes.
describe("emailAddress", () => {
  it("keeps a plain address", () => {
    expect(emailAddress(" hello@example.org ")).toBe("hello@example.org");
  });

  it("drops anything that isn't one address", () => {
    expect(emailAddress("hello")).toBeNull();
    expect(emailAddress("hello@example")).toBeNull();
    expect(emailAddress("a@b.org, c@d.org")).toBeNull();
    expect(emailAddress("a@b.org?subject=x&body=y")).toBeNull();
    expect(emailAddress("a?subject=x@b.org")).toBeNull();
    expect(emailAddress("Name <a@b.org>")).toBeNull();
    expect(emailAddress("a b@c.org")).toBeNull();
    expect(emailAddress(42)).toBeNull();
  });
});

// getActor populates a best-effort handle via Slingshot; handle.invalid must never leak into links.
describe("toActorCard", () => {
  const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;

  it("preserves a resolved handle from getActor and drops handle.invalid", () => {
    expect(
      toActorCard({ did, handle: "alice.example.org", profile: null, organization: null }).handle,
    ).toBe("alice.example.org");
    expect(
      toActorCard({ did, handle: "handle.invalid", profile: null, organization: null }).handle,
    ).toBeNull();
    expect(toActorCard({ did, profile: null, organization: null }).handle).toBeNull();
  });
});

describe("toBadgeDetail and holderQuery", () => {
  const definition = (allowedIssuers?: unknown) =>
    toBadgeDetail({
      uri: "at://did:plc:org/app.certified.badge.definition/2222222222222",
      cid: "bafydef",
      did: "did:plc:org",
      indexedAt: null,
      author: { did: "did:plc:org" },
      record: {
        $type: "app.certified.badge.definition",
        title: "Member",
        badgeType: "membership",
        ...(allowedIssuers !== undefined ? { allowedIssuers } : {}),
        createdAt: "2026-01-01T00:00:00Z",
      },
    } as never);

  // A membership without the list counts its own account's awards; with an
  // empty one, no one's (membership-awards.ts): the two must stay apart.
  it("keeps a missing allowedIssuers apart from an empty one", () => {
    expect(definition()?.allowedIssuers).toBeUndefined();
    expect(definition([])?.allowedIssuers).toEqual([]);
    expect(definition([{ did: "did:plc:org" }])?.allowedIssuers).toEqual(["did:plc:org"]);
    expect(definition(null)?.allowedIssuers).toEqual([]);
    expect(definition([{}, { did: "did:plc:org" }])?.allowedIssuers).toEqual(["did:plc:org"]);
  });

  it("keys holders by the badge, its kind and its list only", () => {
    const detail = definition([]);
    expect(detail && holderQuery(detail)).toEqual({
      uri: "at://did:plc:org/app.certified.badge.definition/2222222222222",
      membership: true,
      allowedIssuers: [],
    });
    const open = definition();
    expect(open && holderQuery(open)).toEqual({
      uri: "at://did:plc:org/app.certified.badge.definition/2222222222222",
      membership: true,
    });
  });
});

describe("permittedIssuers", () => {
  it("is anyone without the list, for any badge", () => {
    expect(permittedIssuers(undefined, false)).toBeNull();
    expect(permittedIssuers(undefined, true)).toBeNull();
  });

  it("is those named in a list, for any badge", () => {
    expect(permittedIssuers(["did:plc:a"], false)).toEqual(["did:plc:a"]);
    expect(permittedIssuers(["did:plc:a"], true)).toEqual(["did:plc:a"]);
  });

  // hypercerts-lexicon#287 scopes "an empty list: no one" to memberships.
  it("reads an empty list as anyone for a badge, and no one for a membership", () => {
    expect(permittedIssuers([], false)).toBeNull();
    expect(permittedIssuers([], true)).toEqual([]);
  });
});
