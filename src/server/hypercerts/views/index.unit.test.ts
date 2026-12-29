import { afterEach, describe, expect, it, vi } from "vitest";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import {
  formatValue,
  getImageUrl,
  getLocationBlobCid,
  getProjectTimeframe,
  toActivityCard,
  toActorCard,
  toActorDetail,
  toAttachment,
  toEmailAddress,
  toEvaluation,
  toPlainLocation,
} from "./index";

// Records are written by anyone, so a URL in one is untrusted. These guard
// what reaches an <img src>.
describe("getImageUrl", () => {
  const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
  const cid = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("never loads an image given as a URL over plain http", () => {
    vi.stubEnv("IMAGE_PROXY_SECRET", "views-unit-test-secret-32-bytes!");
    const image = {
      $type: "org.hypercerts.defs#uri" as const,
      uri: "http://tracker.example/x.gif" as const,
    };
    expect(getImageUrl(did, image, "card")).toBeNull();
  });

  it("routes non-CDN https URI images through the signed proxy and fails closed without a secret", () => {
    const uri = "https://thirdparty.example/photo.jpg" as const;
    const image = { $type: "org.hypercerts.defs#uri" as const, uri };

    vi.stubEnv("IMAGE_PROXY_SECRET", "");
    expect(getImageUrl(did, image, "card")).toBeNull();

    vi.stubEnv("IMAGE_PROXY_SECRET", "views-unit-test-secret-32-bytes!");
    expect(getImageUrl(did, image, "card")).toBe(signImageProxyUrl(uri));
    expect(getImageUrl(did, image, "card")).toMatch(/^\/api\/image\?url=.+&sig=/);

    const cdnUri = `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg` as const;
    expect(
      getImageUrl(did, { $type: "org.hypercerts.defs#uri" as const, uri: cdnUri }, "card"),
    ).toBe(cdnUri);
  });

  it("proxies external attachment picture thumbnails while keeping href as the outbound link", () => {
    const pictureUri = "https://thirdparty.example/evidence/plot.webp";
    const makeAttachment = () =>
      toAttachment(
        {
          uri: `at://${did}/org.hypercerts.context.attachment/a1`,
          did,
          author: { did, profile: null, organization: null },
          record: {
            title: "Field photo",
            createdAt: "2026-06-01T00:00:00Z",
            content: [{ $type: "org.hypercerts.defs#uri", uri: pictureUri }],
          },
        } as unknown as Parameters<typeof toAttachment>[0],
        null,
      );

    vi.stubEnv("IMAGE_PROXY_SECRET", "");
    expect(makeAttachment().files).toEqual([{ href: pictureUri, label: "plot.webp" }]);

    vi.stubEnv("IMAGE_PROXY_SECRET", "views-unit-test-secret-32-bytes!");
    expect(makeAttachment().files).toEqual([
      {
        href: pictureUri,
        label: "plot.webp",
        thumbnail: signImageProxyUrl(pictureUri),
      },
    ]);
  });

  it("reads CIDs from $link, DAG-JSON '/', and parsed CID instances", () => {
    const expected = `https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${cid}@jpeg`;
    for (const ref of [{ $link: cid }, { "/": cid }, { toString: () => cid }]) {
      const image = { $type: "org.hypercerts.defs#smallImage", image: { ref } };
      expect(
        getImageUrl(did, image as unknown as Parameters<typeof getImageUrl>[1], "thumbnail"),
      ).toBe(expected);
    }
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
describe("toPlainLocation", () => {
  const cid = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";

  it("flattens a CID instance in a location blob into a plain JSON string ref", () => {
    const raw = {
      name: "Stockholm, Sweden",
      locationType: "geojson-point",
      location: {
        $type: "org.hypercerts.defs#smallBlob",
        blob: { ref: { toString: () => cid } },
      },
    } as unknown as Parameters<typeof toPlainLocation>[0];
    const roundTripped = JSON.parse(JSON.stringify(toPlainLocation(raw)));
    expect(getLocationBlobCid(roundTripped)).toBe(cid);
  });
});

// A public email becomes a mailto: link, so only a plain address passes.
describe("toEmailAddress", () => {
  it("keeps a plain address", () => {
    expect(toEmailAddress(" hello@example.org ")).toBe("hello@example.org");
  });

  it("drops anything that isn't one address", () => {
    expect(toEmailAddress("hello")).toBeNull();
    expect(toEmailAddress("hello@example")).toBeNull();
    expect(toEmailAddress("a@b.org, c@d.org")).toBeNull();
    expect(toEmailAddress("a@b.org?subject=x&body=y")).toBeNull();
    expect(toEmailAddress("a?subject=x@b.org")).toBeNull();
    expect(toEmailAddress("Name <a@b.org>")).toBeNull();
    expect(toEmailAddress("a b@c.org")).toBeNull();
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
describe("getProjectTimeframe", () => {
  it("spans earliest to latest across explicit start/end dates and undated activities' createdAt", () => {
    expect(
      getProjectTimeframe([
        { startDate: null, endDate: null, createdAt: "2026-12-02T17:00:00.000Z" },
        {
          startDate: "2026-12-03T00:00:00.000Z",
          endDate: "2026-12-20T00:00:00.000Z",
          createdAt: "2026-12-02T17:05:00.000Z",
        },
      ]).label,
    ).toBe("2 Dec 2026 – 20 Dec 2026");
  });

  it("collapses to a single date when earliest and latest fall on the same day", () => {
    expect(
      getProjectTimeframe([
        {
          startDate: "2026-12-05T09:00:00.000Z",
          endDate: "2026-12-05T18:00:00.000Z",
          createdAt: "2026-12-01T12:00:00.000Z",
        },
      ]).label,
    ).toBe("5 Dec 2026");
  });

  it("ignores createdAt when explicit work dates are present", () => {
    expect(
      getProjectTimeframe([
        {
          startDate: "2026-12-10T00:00:00.000Z",
          endDate: "2026-12-15T00:00:00.000Z",
          createdAt: "2026-12-02T12:00:00.000Z",
        },
      ]).label,
    ).toBe("10 Dec 2026 – 15 Dec 2026");
  });

  it("returns null label for an empty or completely undated list", () => {
    expect(getProjectTimeframe([]).label).toBeNull();
    expect(
      getProjectTimeframe([{ startDate: null, endDate: null, createdAt: null }]).label,
    ).toBeNull();
  });
});

describe("hostile values in valid records", () => {
  const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
  const author = { did, profile: null, organization: null };

  it("parses CEL workScope safely with adversarial unclosed backslash payloads (F1)", () => {
    const evil = `scope.hasAny(['${"\\".repeat(80)}])`;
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

  // Anyone can publish an attachment about someone else's project or activity.
  // The API client checks it against its Lexicon, but lets a value whose
  // `$type` the Lexicon doesn't name through as written. One that holds an
  // object where a number or text belongs (`{ "toString": 1 }` in its JSON)
  // shows without that part: an error here fails the page of the record it is
  // about, for every visitor.
  it("maps an attachment holding objects for numbers or text in values of an unknown type", () => {
    const junk = { toString: 1, valueOf: 1 };
    const facets = [{ index: { byteStart: junk, byteEnd: 1 } }];
    const attachment = toAttachment(
      {
        uri: `at://${did}/org.hypercerts.context.attachment/a1`,
        did,
        author,
        record: {
          title: "Report",
          createdAt: "2026-06-01T00:00:00Z",
          description: {
            $type: "com.example.document",
            blocks: [
              { block: { $type: "pub.leaflet.blocks.text", plaintext: "x", facets } },
              { block: { $type: "pub.leaflet.blocks.image", image: { ref: junk } } },
            ],
          },
          content: [{ $type: "com.example.file", blob: { ref: junk } }],
        },
      } as unknown as Parameters<typeof toAttachment>[0],
      null,
    );
    expect(attachment.body).toEqual([{ kind: "paragraph", spans: [{ text: "x" }] }]);
    expect(attachment.files).toEqual([]);
  });

  it("keeps huge numeric strings verbatim instead of overflowing to ∞ in formatValue (#536)", () => {
    const huge = "9".repeat(400);
    expect(formatValue(huge)).toBe(huge);
    expect(formatValue(`-${huge}`)).toBe(`-${huge}`);
    expect(formatValue("1250.5")).toBe("1,250.5");
    expect(formatValue("not-a-number")).toBe("not-a-number");
  });
});
