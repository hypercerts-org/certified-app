import { describe, expect, it } from "vitest";
import {
  emailAddress,
  imageUrl,
  locationBlobCid,
  plainLocation,
  projectTimeframe,
  safeUrl,
  toActorCard,
  toActorDetail,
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

// Project cards summarize the timeframe of their activities; undated activities
// display their creation date, so that date must participate in the span too.
describe("projectTimeframe", () => {
  it("spans earliest to latest across explicit start/end dates and undated activities' createdAt", () => {
    expect(
      projectTimeframe([
        { startDateIso: null, endDateIso: null, createdAtIso: "2026-12-02T17:00:00.000Z" },
        {
          startDateIso: "2026-12-03T00:00:00.000Z",
          endDateIso: "2026-12-20T00:00:00.000Z",
          createdAtIso: "2026-12-02T17:05:00.000Z",
        },
      ]).label,
    ).toBe("2 Dec 2026 – 20 Dec 2026");
  });

  it("collapses to a single date when earliest and latest fall on the same day", () => {
    expect(
      projectTimeframe([
        {
          startDateIso: "2026-12-05T09:00:00.000Z",
          endDateIso: "2026-12-05T18:00:00.000Z",
          createdAtIso: "2026-12-01T12:00:00.000Z",
        },
      ]).label,
    ).toBe("5 Dec 2026");
  });

  it("ignores createdAt when explicit work dates are present", () => {
    expect(
      projectTimeframe([
        {
          startDateIso: "2026-12-10T00:00:00.000Z",
          endDateIso: "2026-12-15T00:00:00.000Z",
          createdAtIso: "2026-12-02T12:00:00.000Z",
        },
      ]).label,
    ).toBe("10 Dec 2026 – 15 Dec 2026");
  });

  it("returns null label for an empty or completely undated list", () => {
    expect(projectTimeframe([]).label).toBeNull();
    expect(
      projectTimeframe([{ startDateIso: null, endDateIso: null, createdAtIso: null }]).label,
    ).toBeNull();
  });
});
