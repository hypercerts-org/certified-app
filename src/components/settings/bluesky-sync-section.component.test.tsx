import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SocialGraphComparison, SocialGraphSyncBatchResult } from "@/actions/settings/types";
import type { ActorCard } from "@/server/hypercerts/views";
import { BlueskySyncSection } from "./bluesky-sync-section";

type CompareResult = ({ ok: true } & SocialGraphComparison) | { ok: false; message: string };

type SyncResult = SocialGraphSyncBatchResult | { ok: false; message: string; unknown?: boolean };

const mocks = {
  toast: vi.fn<(message: string) => void>(),
  toastError: vi.fn<(message: string) => void>(),
  compareSocialGraph: vi.fn<(repoDid: string) => Promise<CompareResult>>(),
  importBlueskyFollows:
    vi.fn<
      (
        repoDid: string,
        dids: string[],
        options?: { skipRevalidate?: boolean },
      ) => Promise<SyncResult>
    >(),
  exportCertifiedFollowsToBluesky: vi.fn<(dids: string[]) => Promise<SyncResult>>(),
  revalidateBlueskySync: vi.fn<(repoDid: string, dids: string[]) => Promise<void>>(),
};

vi.mock("sonner", () => ({
  toast: Object.assign((message: string) => mocks.toast(message), {
    error: (message: string) => mocks.toastError(message),
  }),
}));

vi.mock("@/actions/settings/bluesky-sync", () => ({
  compareSocialGraph: (repoDid: string) => mocks.compareSocialGraph(repoDid),
  importBlueskyFollows: (repoDid: string, dids: string[], options?: { skipRevalidate?: boolean }) =>
    mocks.importBlueskyFollows(repoDid, dids, options),
  exportCertifiedFollowsToBluesky: (dids: string[]) => mocks.exportCertifiedFollowsToBluesky(dids),
  revalidateBlueskySync: (repoDid: string, dids: string[]) =>
    mocks.revalidateBlueskySync(repoDid, dids),
}));

const REPO_A = "did:plc:repoaaaaaaaaaaaaaaaaaaaa";
const REPO_B = "did:plc:repobbbbbbbbbbbbbbbbbbbb";

function actor(did: string, handle: string, displayName: string): ActorCard {
  return {
    did,
    handle,
    displayName,
    description: null,
    avatarUrl: null,
    isOrganization: false,
  };
}

const COMPARISON_A: CompareResult = {
  ok: true,
  certifiedCount: 2,
  blueskyCount: 4,
  inBothCount: 2,
  onlyCertified: [],
  onlyBluesky: [
    actor("did:plc:follow111111111111111111", "alice.bsky.social", "Alice A"),
    actor("did:plc:follow222222222222222222", "bob.bsky.social", "Bob B"),
  ],
  certifiedTruncated: false,
  blueskyTruncated: false,
};

const COMPARISON_B: CompareResult = {
  ok: true,
  certifiedCount: 1,
  blueskyCount: 2,
  inBothCount: 1,
  onlyCertified: [],
  onlyBluesky: [actor("did:plc:follow333333333333333333", "carol.bsky.social", "Carol C")],
  certifiedTruncated: false,
  blueskyTruncated: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.revalidateBlueskySync.mockResolvedValue(undefined);
});

describe("BlueskySyncSection", () => {
  it("stops importing when the page is left, and refreshes for the follows already written", async () => {
    let resolveFirst!: (value: SyncResult) => void;
    mocks.compareSocialGraph.mockResolvedValueOnce(COMPARISON_A);
    mocks.importBlueskyFollows.mockImplementationOnce(
      () =>
        new Promise<SyncResult>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const { user, unmount } = renderWithQuery(
      <BlueskySyncSection repoDid={REPO_A} allowExport={false} />,
    );

    await user.click(await screen.findByRole("button", { name: "Import from Bluesky" }));
    await user.click(screen.getByRole("button", { name: "Import 2" }));
    expect(mocks.importBlueskyFollows).toHaveBeenCalledTimes(1);

    unmount();

    // The first follow lands after unmount: no second one, but its pages must refresh.
    await act(async () => {
      resolveFirst({ ok: true, imported: 1, failed: 0, errors: [] });
      await Promise.resolve();
    });

    expect(mocks.importBlueskyFollows).toHaveBeenCalledTimes(1);
    const [, [written]] = mocks.importBlueskyFollows.mock.calls[0];
    expect(mocks.revalidateBlueskySync).toHaveBeenCalledExactlyOnceWith(REPO_A, [written]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("clears stale rows and cancels in-flight sync when repoDid changes", async () => {
    let resolveRepoB!: (value: CompareResult) => void;
    mocks.compareSocialGraph.mockResolvedValueOnce(COMPARISON_A).mockImplementationOnce(
      () =>
        new Promise<CompareResult>((resolve) => {
          resolveRepoB = resolve;
        }),
    );

    const { user, rerender } = renderWithQuery(
      <BlueskySyncSection repoDid={REPO_A} allowExport={false} />,
    );

    await user.click(await screen.findByRole("button", { name: "Import from Bluesky" }));
    expect(screen.getByText("Alice A")).toBeInTheDocument();

    // Switching repoDid immediately drops Repo A's stale rows and open panel.
    rerender(<BlueskySyncSection repoDid={REPO_B} allowExport={false} />);
    expect(screen.queryByText("Alice A")).not.toBeInTheDocument();
    expect(screen.queryByText("Import follows from Bluesky")).not.toBeInTheDocument();

    await act(async () => {
      resolveRepoB(COMPARISON_B);
      await Promise.resolve();
    });

    await user.click(await screen.findByRole("button", { name: "Import from Bluesky" }));
    expect(screen.getByText("Carol C")).toBeInTheDocument();
    expect(screen.queryByText("Alice A")).not.toBeInTheDocument();
  });

  it("renders post-sync reload errors even when stale data exists and retries load on Done", async () => {
    mocks.compareSocialGraph
      .mockResolvedValueOnce(COMPARISON_A)
      .mockResolvedValueOnce({ ok: false, message: "Couldn't refresh follow counts." })
      .mockResolvedValueOnce(COMPARISON_B);
    mocks.importBlueskyFollows.mockResolvedValue({ ok: true, imported: 1, failed: 0, errors: [] });

    const { user } = renderWithQuery(<BlueskySyncSection repoDid={REPO_A} allowExport={false} />);

    await user.click(await screen.findByRole("button", { name: "Import from Bluesky" }));
    await user.click(screen.getByRole("button", { name: "Import 2" }));

    // Post-sync reload failed: error banner MUST be visible despite stale data still existing.
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't refresh follow counts.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(mocks.compareSocialGraph).toHaveBeenCalledTimes(2);

    // Clicking Done must retry load() because the failed refresh did NOT mark refreshedRef true.
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(mocks.compareSocialGraph).toHaveBeenCalledTimes(3);
  });
});
