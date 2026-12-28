import { describe, expect, it } from "vitest";
import {
  emailAddress,
  imageUrl,
  locationBlobCid,
  plainLocation,
  projectTimeframe,
  safeUrl,
  toActivityCard,
  toActorCard,
  toActorDetail,
  toAttachment,
  toBadgeCard,
  toBadgeDetail,
  toEvaluation,
  toMeasurement,
  toProjectCard,
} from "./index";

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

describe("defensive record mapping and ReDoS resistance", () => {
  const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
  const author = { did, profile: null, organization: null };

  it("parses CEL workScope linearly even with adversarial unclosed backslash payloads (F1)", () => {
    const evil = `scope.hasAny(['${"\\".repeat(80)}])`;
    const start = performance.now();
    const evilCard = toActivityCard({
      uri: `at://${did}/org.hypercerts.claim.activity/a1`,
      cid: "bafy1",
      did,
      indexedAt: null,
      author,
      record: {
        title: "Work",
        workScope: { $type: "org.hypercerts.workscope.cel", expression: evil },
      },
    } as unknown as Parameters<typeof toActivityCard>[0]);
    expect(performance.now() - start).toBeLessThan(100);
    expect(evilCard.scope).toBeNull();

    const goodCard = toActivityCard({
      uri: `at://${did}/org.hypercerts.claim.activity/a2`,
      cid: "bafy2",
      did,
      indexedAt: null,
      author,
      record: {
        title: "Work",
        workScope: {
          $type: "org.hypercerts.workscope.cel",
          expression: "scope.hasAny(['forest_protection', \"coral-reef\"])",
        },
      },
    } as unknown as Parameters<typeof toActivityCard>[0]);
    expect(goodCard.scope).toBe("Forest protection, Coral reef");
  });

  it("handles non-string fields and malformed arrays without throwing (F6, F10, F11, F14, F15)", () => {
    const actorCard = toActorCard({
      did,
      profile: { record: { displayName: { bad: 1 }, description: 42 } },
      organization: null,
    } as unknown as Parameters<typeof toActorCard>[0]);
    expect(actorCard.displayName).toBe(did);
    expect(actorCard.description).toBeNull();

    const projectCard = toProjectCard({
      uri: `at://${did}/org.hypercerts.collection/p1`,
      did,
      author,
      record: { title: 123, shortDescription: { bad: true }, items: [null, {}, "x"] },
    } as unknown as Parameters<typeof toProjectCard>[0]);
    expect(projectCard.title).toBe("Untitled project");
    expect(projectCard.summary).toBeNull();
    expect(projectCard.activityUris).toEqual([]);

    const activityCard = toActivityCard({
      uri: `at://${did}/org.hypercerts.claim.activity/a1`,
      cid: "bafy1",
      did,
      indexedAt: null,
      author,
      record: { title: { x: 1 }, shortDescription: 99 },
    } as unknown as Parameters<typeof toActivityCard>[0]);
    expect(activityCard.title).toBe("Untitled activity");
    expect(activityCard.summary).toBeNull();

    const badgeAward = toBadgeCard({
      uri: `at://${did}/app.certified.badge.award/b1`,
      author,
      responseStatus: "accepted",
      record: { createdAt: "2026-06-01T00:00:00Z" },
      badge: {
        uri: `at://${did}/app.certified.badge.definition/d1`,
        did,
        record: { title: "Partner", badgeType: "recognition", allowedIssuers: "not-an-array" },
      },
    } as unknown as Parameters<typeof toBadgeCard>[0]);
    expect(badgeAward?.title).toBe("Partner");

    const badgeDetail = toBadgeDetail({
      uri: `at://${did}/app.certified.badge.definition/d1`,
      did,
      author,
      record: { title: "Partner", badgeType: "recognition", allowedIssuers: "not-an-array" },
    } as unknown as Parameters<typeof toBadgeDetail>[0]);
    expect(badgeDetail?.allowedIssuers).toEqual([]);
  });

  it("attributes evaluations to their actual publishing author, not claimed evaluators (F2)", () => {
    const claimedVictim = "did:plc:victim111111111111111111";
    const evaluation = toEvaluation(
      {
        uri: `at://${did}/org.hypercerts.context.evaluation/e1`,
        did,
        author: {
          did,
          profile: { record: { displayName: "Real Author" } },
          organization: null,
        },
        record: {
          evaluators: [{ did: claimedVictim }],
          summary: "Assessment text",
          createdAt: "2026-06-01T00:00:00Z",
        },
      } as unknown as Parameters<typeof toEvaluation>[0],
      null,
    );
    expect(evaluation.author.did).toBe(did);
    expect(evaluation.author.displayName).toBe("Real Author");
  });

  it("ignores Object.prototype keys in attachment mimeType and contentType (F13)", () => {
    const attachment = toAttachment(
      {
        uri: `at://${did}/org.hypercerts.context.attachment/a1`,
        did,
        author,
        record: {
          title: "Proto test",
          contentType: "constructor",
          createdAt: "2026-06-01T00:00:00Z",
          content: [
            {
              $type: "org.hypercerts.defs#smallBlob",
              blob: {
                $type: "blob",
                ref: { $link: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku" },
                mimeType: "toString",
                size: 10,
              },
            },
            {
              $type: "org.hypercerts.defs#smallBlob",
              blob: {
                $type: "blob",
                ref: { $link: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku" },
                mimeType: "constructor",
                size: 10,
              },
            },
          ],
        },
      } as unknown as Parameters<typeof toAttachment>[0],
      "https://pds.example",
    );
    expect(attachment.kind).toBe("constructor");
    expect(attachment.files.map((f) => f.label)).toEqual(["File", "File"]);
  });

  // Anyone can publish an attachment, an evaluation or a measurement about
  // someone else's project or activity, and it is read as written. One that
  // holds an object where text or a number belongs (`{ "toString": 1 }` in
  // its JSON) shows without that part: an error here fails the page of the
  // record it is about, for every visitor.
  it("maps a context record holding objects for text or numbers, without throwing", () => {
    const junk = { toString: 1, valueOf: 1 };
    const file = { blob: { ref: { toString: 1 } } };
    const text = { $type: "pub.leaflet.blocks.text", plaintext: "x" };

    const attachment = toAttachment(
      {
        uri: `at://${did}/org.hypercerts.context.attachment/a1`,
        did,
        author: { ...author, profile: { record: { avatar: { image: { ref: junk } } } } },
        record: {
          description: {
            blocks: [
              { block: { ...text, facets: [{ index: { byteStart: junk, byteEnd: 1 } }] } },
              { block: { $type: "pub.leaflet.blocks.image", image: { ref: junk } } },
            ],
          },
          content: [file],
        },
      } as unknown as Parameters<typeof toAttachment>[0],
      null,
    );
    expect(attachment.author.avatarUrl).toBeNull();
    expect(attachment.body).toEqual([{ kind: "paragraph", spans: [{ text: "x" }] }]);
    expect(attachment.files).toEqual([]);

    const evaluation = toEvaluation(
      {
        uri: `at://${did}/org.hypercerts.context.evaluation/e1`,
        did,
        author,
        record: { content: [file] },
      } as unknown as Parameters<typeof toEvaluation>[0],
      null,
    );
    expect(evaluation.files).toEqual([]);

    const measurement = toMeasurement({
      uri: `at://${did}/org.hypercerts.context.measurement/m1`,
      did,
      author,
      record: { sourceUrl: file, methodURI: file, evidenceURI: [file] },
    } as unknown as Parameters<typeof toMeasurement>[0]);
    expect(measurement.files).toEqual([]);
  });
});
