import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RemoveListItemsResult } from "@/actions/list";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { ActorCard, ListItem, Page } from "@/server/hypercerts/views";
import { ManageListItems } from "./manage-list-items";

const mockRemoveListItems =
  vi.fn<(repo: Did, rkey: string, uris: AtUri[]) => Promise<RemoveListItemsResult>>();
const mockRemoveAndDeleteEndorsements =
  vi.fn<
    (
      repo: Did,
      rkey: string,
      items: Array<{ uri: AtUri; subjectDid?: Did }>,
    ) => Promise<
      | { ok: true; removed: number; deleted: number; indexed: boolean }
      | { ok: false; reason: string; message: string }
    >
  >();
const mockToast = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/actions/list", () => ({
  removeListItems: (repo: Did, rkey: string, uris: AtUri[]) =>
    mockRemoveListItems(repo, rkey, uris),
  removeAndDeleteEndorsements: (
    repo: Did,
    rkey: string,
    items: Array<{ uri: AtUri; subjectDid?: Did }>,
  ) => mockRemoveAndDeleteEndorsements(repo, rkey, items),
}));

vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => mockToast(...args), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const REPO = "did:plc:owner111111111111111111";
const OTHER_ISSUER = "did:plc:other222222222222222222";
const LIST_URI = `at://${REPO}/org.hypercerts.collection/list001` as const;

function actor(did: Did, handle: string, displayName: string): ActorCard {
  return {
    did,
    handle,
    displayName,
    description: null,
    avatarUrl: null,
    isOrganization: false,
  };
}

const OWN_ENDORSEMENT: ListItem = {
  kind: "endorsement",
  uri: `at://${REPO}/app.certified.badge.award/award001`,
  issuer: actor(REPO, "owner.example", "Owner Org"),
  subject: actor("did:plc:subj1111111111111111111", "alice.example", "Alice"),
  dateLabel: "15 Jun 2026",
};

const PAGE2_OTHER_ENDORSEMENT: ListItem = {
  kind: "endorsement",
  uri: `at://${OTHER_ISSUER}/app.certified.badge.award/award002`,
  issuer: actor(OTHER_ISSUER, "other.example", "Other Org"),
  subject: actor("did:plc:subj2222222222222222222", "bob.example", "Bob"),
  dateLabel: "14 Jun 2026",
};

beforeEach(() => {
  mockRemoveListItems.mockReset();
  mockRemoveAndDeleteEndorsements.mockReset();
  mockToast.mockReset();
  mockToastError.mockReset();
});

describe("ManageListItems", () => {
  it("clears stale selections when revision changes so dropped page-2 items are never counted or submitted", async () => {
    mockRemoveListItems.mockResolvedValue({ ok: true, removed: 1, indexed: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const page2: Page<ListItem> = { items: [PAGE2_OTHER_ENDORSEMENT], cursor: null };
        return new Response(JSON.stringify(page2), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    const initialRev1: Page<ListItem> = { items: [OWN_ENDORSEMENT], cursor: "page-2" };

    const { user, rerender } = renderWithQuery(
      <ManageListItems
        repo={REPO}
        rkey="list001"
        list={LIST_URI}
        kind="Endorsements"
        initial={initialRev1}
        revision="rev-1"
      />,
    );

    // Load page 2 and select both the page-1 endorsement and the page-2 endorsement.
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(
      await screen.findByRole("checkbox", { name: "Select Other Org's endorsement" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select Owner Org's endorsement" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Other Org's endorsement" }));
    expect(screen.getByRole("button", { name: "Remove from list (2)" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove and delete (1)" })).toBeEnabled();

    // Server refresh bumps revision, resetting pagination back to page 1.
    rerender(
      <ManageListItems
        repo={REPO}
        rkey="list001"
        list={LIST_URI}
        kind="Endorsements"
        initial={{ items: [OWN_ENDORSEMENT], cursor: "page-2-new" }}
        revision="rev-2"
      />,
    );

    // Stale selection from rev-1 must be cleared immediately.
    expect(screen.getByRole("button", { name: "Remove from list" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove and delete" })).toBeDisabled();
    expect(
      screen.getByRole("checkbox", { name: "Select Owner Org's endorsement" }),
    ).not.toBeChecked();

    // Re-selecting only the visible item submits ONLY that URI.
    await user.click(screen.getByRole("checkbox", { name: "Select Owner Org's endorsement" }));
    await user.click(screen.getByRole("button", { name: "Remove from list (1)" }));

    expect(mockRemoveListItems).toHaveBeenCalledWith(REPO, "list001", [OWN_ENDORSEMENT.uri]);
    expect(mockToast).toHaveBeenCalledWith("Removed 1 item from list");
  });

  it("shows accurate confirmation copy for mixed own and external endorsements and invokes removeAndDeleteEndorsements", async () => {
    mockRemoveAndDeleteEndorsements.mockResolvedValue({
      ok: true,
      removed: 2,
      deleted: 1,
      indexed: true,
    });

    const initial: Page<ListItem> = {
      items: [OWN_ENDORSEMENT, PAGE2_OTHER_ENDORSEMENT],
      cursor: null,
    };

    const { user } = renderWithQuery(
      <ManageListItems
        repo={REPO}
        rkey="list001"
        list={LIST_URI}
        kind="Endorsements"
        initial={initial}
        revision="rev-1"
      />,
    );

    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Remove and delete (1)" }));

    const dialog = screen.getByRole("dialog", { name: "Remove and delete this endorsement?" });
    expect(dialog).toHaveTextContent(
      "1 of your endorsements will be removed from this list and permanently deleted. 1 from other accounts will only be removed from this list.",
    );

    await user.click(within(dialog).getByRole("button", { name: "Remove and delete" }));

    expect(mockRemoveAndDeleteEndorsements).toHaveBeenCalledWith(REPO, "list001", [
      { uri: OWN_ENDORSEMENT.uri, subjectDid: "did:plc:subj1111111111111111111" },
      { uri: PAGE2_OTHER_ENDORSEMENT.uri, subjectDid: "did:plc:subj2222222222222222222" },
    ]);
    expect(mockToast).toHaveBeenCalledWith("Removed and deleted 1 endorsement", undefined);
  });
});
