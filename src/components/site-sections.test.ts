import { describe, expect, it } from "vitest";
import { FEED_PAGE, NETWORK_PAGES, phoneHeaderTitle } from "./site-sections";

describe("phoneHeaderTitle", () => {
  it("maps network, app, help, legal, sign-in, and settings routes to their header title", () => {
    expect(phoneHeaderTitle("/explore")).toBe("Explore");
    expect(phoneHeaderTitle("/explore/projects")).toBe("Explore");
    expect(phoneHeaderTitle("/graph")).toBe("Graph");
    expect(phoneHeaderTitle("/feed")).toBe("Feed");
    expect(phoneHeaderTitle("/apps")).toBe("Apps");
    expect(phoneHeaderTitle("/help")).toBe("Help & FAQ");
    expect(phoneHeaderTitle("/terms")).toBe("Terms of Service");
    expect(phoneHeaderTitle("/privacy")).toBe("Privacy Policy");
    expect(phoneHeaderTitle("/imprint")).toBe("Imprint");
    expect(phoneHeaderTitle("/dsa")).toBe("Digital Services Act");
    expect(phoneHeaderTitle("/sign-in")).toBe("Sign in");
    expect(phoneHeaderTitle("/sign-in/error")).toBe("Sign in");
    expect(phoneHeaderTitle("/settings")).toBe("Settings");
    expect(phoneHeaderTitle("/settings/appearance")).toBe("Settings");
    expect(phoneHeaderTitle("/did:plc:group1/settings")).toBe("Organization settings");
  });

  it("maps workspace sections and form sub-pages to their matching header titles", () => {
    expect(phoneHeaderTitle("/did:plc:abc123/workspace")).toBe("Overview");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects")).toBe("Projects");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects/new-project")).toBe("New project");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects/new-update")).toBe(
      "Post an update",
    );
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects/edit-project/rkey1")).toBe(
      "Edit project",
    );
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects/edit-activity/rkey1")).toBe(
      "Edit activity",
    );
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/projects/edit-update/rkey1")).toBe(
      "Edit update",
    );
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/groups")).toBe("Organizations");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/groups/new")).toBe("New organization");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/members")).toBe("Members");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/members/activity")).toBe("Activity log");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/endorsements")).toBe("Recognition");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/badges")).toBe("Recognition");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/badges/new")).toBe("Create badge");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/followers")).toBe("Recognition");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/lists")).toBe("Recognition");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/lists/rkey1")).toBe("List");
    expect(phoneHeaderTitle("/did:plc:abc123/workspace/profile")).toBe("Profile");
    expect(phoneHeaderTitle("/did:plc:abc123/edit")).toBe("Profile");
  });

  it("maps public profiles and detail routes consistently, returning null only for root/unknown paths", () => {
    expect(phoneHeaderTitle("/alice.bsky.social")).toBe("Public Profile");
    expect(phoneHeaderTitle("/alice.bsky.social/projects")).toBe("Public Profile");
    expect(phoneHeaderTitle("/did:plc:abc123")).toBe("Public Profile");
    expect(phoneHeaderTitle("/alice.bsky.social/project/abc")).toBe("Project");
    expect(phoneHeaderTitle("/alice.bsky.social/activity/abc")).toBe("Activity");
    expect(phoneHeaderTitle("/alice.bsky.social/badge/abc")).toBe("Badge");
    expect(phoneHeaderTitle("/alice.bsky.social/receipt/abc")).toBe("Receipt");
    expect(phoneHeaderTitle("/did:plc:abc123/receipt/3n4vio4rrks2c")).toBe("Receipt");
    expect(phoneHeaderTitle("/alice.bsky.social/lists/abc")).toBe("List");
    expect(phoneHeaderTitle("/workspace")).toBe("Overview");
    expect(phoneHeaderTitle("/")).toBeNull();
    expect(phoneHeaderTitle("/nonexistent")).toBeNull();
    expect(phoneHeaderTitle("/did:invalid")).toBeNull();
    expect(phoneHeaderTitle("/foo..bar")).toBeNull();
    expect(phoneHeaderTitle("/-bad.example")).toBeNull();
  });
});

describe("network section alignment", () => {
  it("provides descriptions for Feed, Explore, and Graph so mobile and tablet menus match desktop order", () => {
    const pages = [FEED_PAGE, ...NETWORK_PAGES];
    expect(pages.map((p) => p.label)).toEqual(["Feed", "Explore", "Graph"]);
    for (const page of pages) {
      expect(page.description.length).toBeGreaterThan(0);
    }
  });
});
