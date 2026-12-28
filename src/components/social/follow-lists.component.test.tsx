import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ProjectFollowRow } from "@/server/hypercerts/queries";
import type { PersonRow } from "@/server/hypercerts/views";
import { FollowingLists } from "./follow-lists";

const OWNER_DID = "did:plc:owner111111111111111111";
const ORG_DID = "did:plc:org11111111111111111111";

const ACCOUNT_ROW: PersonRow = {
  uri: `at://${OWNER_DID}/app.bsky.graph.follow/follow001`,
  actor: {
    did: "did:plc:alice111111111111111111",
    handle: "alice.example",
    displayName: "Alice",
    description: null,
    avatarUrl: null,
    isOrganization: false,
  },
  note: null,
  dateLabel: "15 Jun 2026",
};

const PROJECT_ROW: ProjectFollowRow = {
  follow: {
    uri: `at://${OWNER_DID}/app.certified.graph.follow/pfollow001`,
    cid: "bafyreipfollow1",
  },
  project: {
    uri: `at://${ORG_DID}/org.hypercerts.collection/proj1`,
    rkey: "proj1",
    authorDid: ORG_DID,
    title: "River Restoration",
    summary: null,
    activityUris: [],
    coverUrl: null,
    avatarUrl: null,
    location: null,
    point: null,
    createdLabel: "15 Jun 2026",
    createdAt: "2026-06-15T12:00:00.000Z",
  },
  author: {
    did: ORG_DID,
    handle: "org.example",
    displayName: "River Org",
    description: null,
    avatarUrl: null,
    isOrganization: true,
  },
};

describe("FollowingLists", () => {
  it("omits aria-labelledby when only accounts are present so no dangling ID reference exists", () => {
    const { container } = renderWithQuery(
      <FollowingLists
        did={OWNER_DID}
        accounts={{ items: [ACCOUNT_ROW], cursor: null }}
        projects={{ items: [], cursor: null }}
        path="/owner.example/following"
      />,
    );

    const section = container.querySelector("section.following-list");
    expect(section).not.toBeNull();
    expect(section).not.toHaveAttribute("aria-labelledby");
    expect(screen.queryByRole("heading", { name: "Accounts" })).not.toBeInTheDocument();
  });

  it("omits aria-labelledby when only projects are present so no dangling ID reference exists", () => {
    const { container } = renderWithQuery(
      <FollowingLists
        did={OWNER_DID}
        accounts={{ items: [], cursor: null }}
        projects={{ items: [PROJECT_ROW], cursor: null }}
        path="/owner.example/following"
      />,
    );

    const section = container.querySelector("section.following-list");
    expect(section).not.toBeNull();
    expect(section).not.toHaveAttribute("aria-labelledby");
    expect(screen.queryByRole("heading", { name: "Projects" })).not.toBeInTheDocument();
  });

  it("labels both regions with matching headings when both accounts and projects are present", () => {
    renderWithQuery(
      <FollowingLists
        did={OWNER_DID}
        accounts={{ items: [ACCOUNT_ROW], cursor: null }}
        projects={{ items: [PROJECT_ROW], cursor: null }}
        path="/owner.example/following"
      />,
    );

    expect(screen.getByRole("region", { name: "Accounts" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Projects" })).toBeInTheDocument();
  });

  it("renders a single empty state when neither accounts nor projects are followed", () => {
    renderWithQuery(
      <FollowingLists
        did={OWNER_DID}
        accounts={{ items: [], cursor: null }}
        projects={{ items: [], cursor: null }}
        path="/owner.example/following"
      />,
    );

    expect(screen.getByText("No accounts or projects followed yet")).toBeInTheDocument();
  });
});
