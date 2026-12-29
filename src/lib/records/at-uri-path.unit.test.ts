import { describe, expect, it } from "vitest";
import { getAtUriDestination, parseAtUriPath } from "./at-uri-path";

const SAMPLE_DID = "did:plc:4e6f7ttsgwnupd7w3rhpkxvc" as const;

describe("parseAtUriPath", () => {
  it("parses pdsls-style /at://, collapsed /at:/, uppercase /AT://, and percent-encoded record paths", () => {
    const expected = {
      kind: "activity",
      authority: SAMPLE_DID,
      authorityKind: "did",
      collection: "org.hypercerts.claim.activity",
      rkey: "3mm6gvnxpsn2o",
    };

    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`),
    ).toEqual(expected);
    expect(
      parseAtUriPath(`/at:/${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o/`),
    ).toEqual(expected);
    expect(
      parseAtUriPath(`/AT://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o`),
    ).toEqual(expected);
    expect(
      parseAtUriPath(
        `/at%3A%2F%2F${encodeURIComponent(SAMPLE_DID)}%2Forg.hypercerts.claim.activity%2F3mm6gvnxpsn2o`,
      ),
    ).toEqual(expected);
  });

  it("supports collections, badge definitions, did:web, handle authorities, profile records, and collection tabs", () => {
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.collection/3mmeoo5h2ws2q`)).toEqual({
      kind: "collection",
      authority: SAMPLE_DID,
      authorityKind: "did",
      collection: "org.hypercerts.collection",
      rkey: "3mmeoo5h2ws2q",
    });

    expect(
      parseAtUriPath("/at://did:web:example.com/app.certified.badge.definition/3mz62dbgyff2t"),
    ).toEqual({
      kind: "badge",
      authority: "did:web:example.com",
      authorityKind: "did",
      collection: "app.certified.badge.definition",
      rkey: "3mz62dbgyff2t",
    });

    expect(parseAtUriPath(`/at://${SAMPLE_DID}`)).toEqual({
      kind: "profile",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });

    expect(parseAtUriPath("/at://MaEarth.com/app.certified.actor.profile/self")).toEqual({
      kind: "profile",
      authority: "maearth.com",
      authorityKind: "handle",
    });

    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.certified.actor.organization/self`)).toEqual({
      kind: "profile",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });

    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.bsky.actor.profile`)).toEqual({
      kind: "profile",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });

    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity`)).toEqual({
      kind: "profile",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.collection`)).toEqual({
      kind: "projects",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.certified.badge.definition`)).toEqual({
      kind: "badges-issued",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.certified.graph.follow`)).toEqual({
      kind: "following",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.certified.graph.entityFollow`)).toEqual({
      kind: "following",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.funding.receipt`)).toEqual({
      kind: "funding",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.funding.receipt/3mm6gvnxpsn2o`),
    ).toEqual({
      kind: "receipt",
      authority: SAMPLE_DID,
      authorityKind: "did",
      collection: "org.hypercerts.funding.receipt",
      rkey: "3mm6gvnxpsn2o",
    });
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.context.evaluation`)).toEqual({
      kind: "evaluations",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });
    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.context.evaluation/3mm6gvnxpsn2o`),
    ).toEqual({
      kind: "evaluations",
      authority: SAMPLE_DID,
      authorityKind: "did",
    });

    expect(parseAtUriPath("/at://did:web:localhosting.com")).toEqual({
      kind: "profile",
      authority: "did:web:localhosting.com",
      authorityKind: "did",
    });
  });

  it("rejects malformed DIDs, IPv4 literals, localhost did:web, traversal, extra segments, and unsupported collections", () => {
    expect(parseAtUriPath("/")).toBeNull();
    expect(parseAtUriPath("/at://")).toBeNull();
    expect(parseAtUriPath("/at://not-a-valid-authority")).toBeNull();
    expect(parseAtUriPath("/at://did:plc:%25")).toBeNull();
    expect(parseAtUriPath("/at://did:plc:short")).toBeNull();
    expect(parseAtUriPath("/at://did:web:localhost")).toBeNull();
    expect(parseAtUriPath("/at://did:web:example.com%3A8080")).toBeNull();
    expect(
      parseAtUriPath("/at://127.0.0.1/org.hypercerts.claim.activity/3mm6gvnxpsn2o"),
    ).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/app.certified.actor.profile/..`)).toBeNull();
    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.context.measurement/3mm6gvnxpsn2o`),
    ).toBeNull();
    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/3mm6gvnxpsn2o/extra`),
    ).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/..`)).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/%2e%2e`)).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/toString`)).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/constructor`)).toBeNull();
    expect(parseAtUriPath(`/at://${SAMPLE_DID}/__proto__`)).toBeNull();
    expect(parseAtUriPath("/at://%E0%A4%A")).toBeNull();
    expect(
      parseAtUriPath(`/at://${SAMPLE_DID}/org.hypercerts.claim.activity/${"a".repeat(1025)}`),
    ).toBeNull();
  });
});

describe("getAtUriDestination", () => {
  it("builds canonical handle or DID paths for every supported record and tab kind", () => {
    expect(
      getAtUriDestination(
        { kind: "profile", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one");

    expect(
      getAtUriDestination(
        { kind: "projects", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/projects");

    expect(
      getAtUriDestination(
        { kind: "badges-issued", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/badges/issued");

    expect(
      getAtUriDestination(
        { kind: "following", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/following");

    expect(
      getAtUriDestination(
        { kind: "funding", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/funding");

    expect(
      getAtUriDestination(
        {
          kind: "receipt",
          authority: SAMPLE_DID,
          authorityKind: "did",
          collection: "org.hypercerts.funding.receipt",
          rkey: "3mm6gvnxpsn2o",
        },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/receipt/3mm6gvnxpsn2o");

    expect(
      getAtUriDestination(
        { kind: "evaluations", authority: SAMPLE_DID, authorityKind: "did" },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/evaluations");

    expect(
      getAtUriDestination(
        {
          kind: "activity",
          authority: SAMPLE_DID,
          authorityKind: "did",
          collection: "org.hypercerts.claim.activity",
          rkey: "3mm6gvnxpsn2o",
        },
        "forest.certified.one",
      ),
    ).toBe("/forest.certified.one/activity/3mm6gvnxpsn2o");

    expect(
      getAtUriDestination(
        {
          kind: "badge",
          authority: SAMPLE_DID,
          authorityKind: "did",
          collection: "app.certified.badge.definition",
          rkey: "3mz62dbgyff2t",
        },
        SAMPLE_DID,
      ),
    ).toBe(`/${SAMPLE_DID}/badge/3mz62dbgyff2t`);

    const collection = {
      kind: "collection" as const,
      authority: SAMPLE_DID,
      authorityKind: "did" as const,
      collection: "org.hypercerts.collection",
      rkey: "3mmeoo5h2ws2q",
    };
    expect(getAtUriDestination(collection, "forest.certified.one", "project")).toBe(
      "/forest.certified.one/project/3mmeoo5h2ws2q",
    );
    expect(getAtUriDestination(collection, SAMPLE_DID, "list")).toBe(
      `/${SAMPLE_DID}/lists/3mmeoo5h2ws2q`,
    );
  });
});
