import { QueryClient } from "@tanstack/react-query";
import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddReactionResult, RemoveReactionResult } from "@/actions/reaction";
import { queryKeys, type ReactionsBatchResponse } from "@/lib/query-keys";
import { ReactionButton } from "./reaction-button";

const mockPush = vi.fn();
const mockPathname = vi.fn(() => "/records/activity-1");
const mockAddReaction =
  vi.fn<
    (input: {
      kind: "like" | "repost";
      repo: string;
      subject: string;
    }) => Promise<AddReactionResult>
  >();
const mockRemoveReaction =
  vi.fn<
    (input: {
      kind: "like" | "repost";
      repo: string;
      subject: string;
      uris: string[];
    }) => Promise<RemoveReactionResult>
  >();
const mockToastError = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
}));

vi.mock("@/actions/reaction", () => ({
  addReaction: (input: { kind: "like" | "repost"; repo: string; subject: string }) =>
    mockAddReaction(input),
  removeReaction: (input: {
    kind: "like" | "repost";
    repo: string;
    subject: string;
    uris: string[];
  }) => mockRemoveReaction(input),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const ACTOR = "did:plc:actor111111111111111111";
const SUBJECT = "at://did:plc:author11111111111111111/org.hypercerts.claim.activity/abc123";
const LIKE_URI = `at://${ACTOR}/app.certified.feed.like/like001`;
const REPOST_URI = `at://${ACTOR}/app.certified.feed.repost/repost001`;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockPush.mockReset();
  mockPathname.mockReset();
  mockPathname.mockReturnValue("/records/activity-1");
  mockAddReaction.mockReset();
  mockRemoveReaction.mockReset();
  mockToastError.mockReset();
});

describe("ReactionButton", () => {
  it("applies optimistic like count and pressed state immediately, then commits on success", async () => {
    const pending = deferred<AddReactionResult>();
    mockAddReaction.mockReturnValue(pending.promise);

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 60_000 },
        mutations: { retry: false },
      },
    });
    const batchKey = queryKeys.reactionsBatch([SUBJECT]);
    queryClient.setQueryData<ReactionsBatchResponse>(batchKey, {
      actor: ACTOR,
      reactions: {
        [SUBJECT]: {
          like: { count: 2, uri: null },
          repost: { count: 0, uri: null },
        },
      },
    });

    const { user } = renderWithQuery(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={2}
        initialUri={null}
        variant="post"
      />,
      { queryClient },
    );

    const likeButton = screen.getByRole("button", { name: "Like" });
    expect(likeButton).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "View 2 likes" })).toHaveTextContent("2");

    await user.click(likeButton);

    // Immediately reflects optimistic pressed state and incremented count while pending.
    const pendingButton = screen.getByRole("button", { name: "Unlike" });
    expect(pendingButton).toHaveAttribute("aria-pressed", "true");
    expect(pendingButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "View 3 likes" })).toHaveTextContent("3");
    expect(mockAddReaction).toHaveBeenCalledWith({
      kind: "like",
      repo: ACTOR,
      subject: SUBJECT,
    });

    await act(async () => {
      pending.resolve({ ok: true, uri: LIKE_URI, indexed: true });
    });

    const settledButton = screen.getByRole("button", { name: "Unlike" });
    expect(settledButton).toBeEnabled();
    expect(settledButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "View 3 likes" })).toHaveTextContent("3");
    expect(
      queryClient.getQueryData<ReactionsBatchResponse>(batchKey)?.reactions[SUBJECT].like,
    ).toEqual({
      count: 3,
      uri: LIKE_URI,
    });
  });

  it("removes an existing repost optimistically and passes the reaction URI to removeReaction", async () => {
    const pending = deferred<RemoveReactionResult>();
    mockRemoveReaction.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(
      <ReactionButton
        kind="repost"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={1}
        initialUri={REPOST_URI}
        variant="header"
      />,
    );

    const undoButton = screen.getByRole("button", { name: "Undo repost" });
    expect(undoButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "View 1 repost" })).toHaveTextContent("1");

    await user.click(undoButton);

    const pendingButton = screen.getByRole("button", { name: "Repost" });
    expect(pendingButton).toHaveAttribute("aria-pressed", "false");
    expect(pendingButton).toBeDisabled();
    expect(screen.queryByRole("button", { name: /View .* repost/ })).not.toBeInTheDocument();
    expect(mockRemoveReaction).toHaveBeenCalledWith({
      kind: "repost",
      repo: ACTOR,
      subject: SUBJECT,
      uris: [REPOST_URI],
    });

    await act(async () => {
      pending.resolve({ ok: true, uri: null, indexed: true });
    });

    expect(screen.getByRole("button", { name: "Repost" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Repost" })).toHaveAttribute("aria-pressed", "false");
  });

  it("rolls back optimistic state and notifies on action failure", async () => {
    const pending = deferred<AddReactionResult>();
    mockAddReaction.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={4}
        initialUri={null}
        variant="post"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Like" }));
    expect(screen.getByRole("button", { name: "Unlike" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "View 5 likes" })).toBeInTheDocument();

    await act(async () => {
      pending.resolve({
        ok: false,
        reason: "unavailable",
        message: "The like didn't go through. Please try again.",
      });
    });

    const rolledBack = screen.getByRole("button", { name: "Like" });
    expect(rolledBack).toBeEnabled();
    expect(rolledBack).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "View 4 likes" })).toHaveTextContent("4");
    expect(mockToastError).toHaveBeenCalledWith("The like didn't go through. Please try again.");
  });

  it("rolls back and shows an unknown-outcome toast when the action rejects", async () => {
    const pending = deferred<AddReactionResult>();
    mockAddReaction.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(
      <ReactionButton
        kind="repost"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={0}
        initialUri={null}
        variant="post"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Repost" }));
    expect(screen.getByRole("button", { name: "Undo repost" })).toBeDisabled();

    await act(async () => {
      pending.reject(new Error("network lost"));
    });

    const rolledBack = screen.getByRole("button", { name: "Repost" });
    expect(rolledBack).toBeEnabled();
    expect(rolledBack).toHaveAttribute("aria-pressed", "false");
    expect(mockToastError).toHaveBeenCalledWith("We couldn't confirm the repost. Reload to check.");
  });

  it("holds the written state across stale server rerenders when the index lags (indexed: false)", async () => {
    mockAddReaction.mockResolvedValue({ ok: true, uri: LIKE_URI, indexed: false });
    mockRemoveReaction.mockResolvedValue({ ok: true, uri: null, indexed: true });

    const { user, rerender } = renderWithQuery(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={2}
        initialUri={null}
        variant="post"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Like" }));

    const likedButton = await screen.findByRole("button", { name: "Unlike" });
    expect(likedButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "View 3 likes" })).toHaveTextContent("3");

    // Server rerenders with the old unindexed props; override must hold the written state.
    rerender(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={ACTOR}
        initialCount={2}
        initialUri={null}
        variant="post"
      />,
    );
    expect(screen.getByRole("button", { name: "Unlike" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "View 3 likes" })).toHaveTextContent("3");

    // Undoing while holding the written state passes the newly written URI.
    await user.click(screen.getByRole("button", { name: "Unlike" }));
    expect(mockRemoveReaction).toHaveBeenCalledWith({
      kind: "like",
      repo: ACTOR,
      subject: SUBJECT,
      uris: [LIKE_URI],
    });
  });

  it("redirects signed-out visitors to sign-in with the return path instead of invoking actions", async () => {
    const { user } = renderWithQuery(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        path="/activities/123"
        actor={null}
        initialCount={5}
        initialUri={null}
        variant="post"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Like" }));

    expect(mockAddReaction).not.toHaveBeenCalled();
    expect(mockRemoveReaction).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/sign-in?returnTo=%2Factivities%2F123");
  });

  it("disables while hydrating and triggers retry notification when batch loading failed", async () => {
    const onRetryLoad = vi.fn();

    const { user, rerender } = renderWithQuery(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={undefined}
        initialCount={0}
        initialUri={null}
        variant="post"
      />,
    );

    expect(screen.getByRole("button", { name: "Like" })).toBeDisabled();

    rerender(
      <ReactionButton
        kind="like"
        subject={SUBJECT}
        actor={undefined}
        initialCount={0}
        initialUri={null}
        variant="post"
        loadFailed
        onRetryLoad={onRetryLoad}
      />,
    );

    const retryButton = screen.getByRole("button", { name: "Like" });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);

    expect(onRetryLoad).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith("Couldn't load likes right now. Retrying…");
    expect(mockAddReaction).not.toHaveBeenCalled();
  });
});
