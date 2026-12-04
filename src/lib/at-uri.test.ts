import { describe, expect, it } from "vitest";
import { atUriDestination, parseAtUriPath } from "./at-uri";

describe("parseAtUriPath", () => {
  it("parses pdsls-style /at:// activity, collection, badge, and profile paths", () => {
    expect(
      parseAtUriPath(
        "/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o",
      ),
    ).toEqual({
      kind: "activity",
      authority: "did:plc:4e6f7ttsgwnupd7w3rhpkxvc",
      authorityKind: "did",
      collection: "org.hypercerts.claim.activity",
      rkey: "3mm6gvnxpsn2o",
    });

    expect(
      parseAtUriPath(
        "/at://did:plc:fy7se5rntzrxaypm744nmcou/org.hypercerts.collection/3mmeoo5h2ws2q",
      ),
    ).toEqual({
      kind: "collection",
      authority: "did:plc:fy7se5rntzrxaypm744nmcou",
      authorityKind: "did",
      collection: "org.hypercerts.collection",
      rkey: "3mmeoo5h2ws2q",
    });

    expect(
      parseAtUriPath(
        "/at://did:plc:ipcx4wzsuz3c6nkqgas75rxw/app.certified.badge.definition/3mz62dbgyff2t",
      ),
    ).toEqual({
      kind: "badge",
      authority: "did:plc:ipcx4wzsuz3c6nkqgas75rxw",
      authorityKind: "did",
      collection: "app.certified.badge.definition",
      rkey: "3mz62dbgyff2t",
    });

    expect(parseAtUriPath("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc")).toEqual({
      kind: "profile",
      authority: "did:plc:4e6f7ttsgwnupd7w3rhpkxvc",
      authorityKind: "did",
    });

    expect(
      parseAtUriPath("/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/app.certified.actor.profile/self"),
    ).toEqual({
      kind: "profile",
      authority: "did:plc:4e6f7ttsgwnupd7w3rhpkxvc",
      authorityKind: "did",
    });
  });

  it("handles CDN-collapsed /at:/ slashes, percent-encoded URIs, and handle authorities", () => {
    expect(
      parseAtUriPath(
        "/at:/did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o",
      ),
    ).toMatchObject({
      kind: "activity",
      authority: "did:plc:4e6f7ttsgwnupd7w3rhpkxvc",
      rkey: "3mm6gvnxpsn2o",
    });

    expect(
      parseAtUriPath(
        "/at%3A%2F%2Fdid:plc:4e6f7ttsgwnupd7w3rhpkxvc%2Forg.hypercerts.claim.activity%2F3mm6gvnxpsn2o",
      ),
    ).toMatchObject({
      kind: "activity",
      authority: "did:plc:4e6f7ttsgwnupd7w3rhpkxvc",
      rkey: "3mm6gvnxpsn2o",
    });

    expect(parseAtUriPath("/at://MaEarth.com/org.hypercerts.collection/3mmeoo5h2ws2q")).toEqual({
      kind: "collection",
      authority: "maearth.com",
      authorityKind: "handle",
      collection: "org.hypercerts.collection",
      rkey: "3mmeoo5h2ws2q",
    });
  });

  it("rejects unsupported collections, malformed paths, and traversal/open-redirect inputs", () => {
    for (const bad of [
      "/",
      "/welcome",
      "/at://",
      "/at://not-a-handle",
      "/at://did:plc:abc/org.hypercerts.funding.receipt/3abc",
      "/at://did:plc:abc/org.hypercerts.claim.activity",
      "/at://did:plc:abc/org.hypercerts.claim.activity/..",
      "/at://did:plc:abc/org.hypercerts.claim.activity/3abc/extra",
      "/at:///evil.example/org.hypercerts.claim.activity/3abc",
      "/at://%E0%A4%A",
    ]) {
      expect(parseAtUriPath(bad)).toBeNull();
    }
  });
});

describe("atUriDestination", () => {
  it("builds canonical handle-based paths for each supported record type", () => {
    const activity = parseAtUriPath(
      "/at://did:plc:4e6f7ttsgwnupd7w3rhpkxvc/org.hypercerts.claim.activity/3mm6gvnxpsn2o",
    );
    expect(activity).not.toBeNull();
    if (activity) {
      expect(atUriDestination(activity, "forest.certified.one")).toBe(
        "/forest.certified.one/activity/3mm6gvnxpsn2o",
      );
      expect(atUriDestination(activity, "did:plc:4e6f7ttsgwnupd7w3rhpkxvc")).toBe(
        "/did:plc:4e6f7ttsgwnupd7w3rhpkxvc/activity/3mm6gvnxpsn2o",
      );
    }

    const collection = parseAtUriPath(
      "/at://did:plc:fy7se5rntzrxaypm744nmcou/org.hypercerts.collection/3mmeoo5h2ws2q",
    );
    expect(collection).not.toBeNull();
    if (collection) {
      expect(atUriDestination(collection, "arc.certified.one", "project")).toBe(
        "/arc.certified.one/project/3mmeoo5h2ws2q",
      );
      expect(atUriDestination(collection, "arc.certified.one", "list")).toBe(
        "/arc.certified.one/lists/3mmeoo5h2ws2q",
      );
    }
  });
});
