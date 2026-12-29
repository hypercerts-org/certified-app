import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeleteCommentResult, PostCommentResult } from "@/actions/comment";
import type { CommentItem } from "@/lib/records/comments";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { RecordComments } from "./comments";

const mockPostComment =
  vi.fn<(input: { repo: Did; subject: string; text: string }) => Promise<PostCommentResult>>();
const mockDeleteComment =
  vi.fn<(input: { commentUri: AtUri; subject: string }) => Promise<DeleteCommentResult>>();
const mockToastError = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/alice.example/projects/proj1",
}));

vi.mock("@/actions/comment", () => ({
  postComment: (input: { repo: Did; subject: string; text: string }) => mockPostComment(input),
  deleteComment: (input: { commentUri: AtUri; subject: string }) => mockDeleteComment(input),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const ACTOR_DID = "did:plc:actor111111111111111111" as const;
const OTHER_DID = "did:plc:other222222222222222222" as const;
const SUBJECT = "at://did:plc:author11111111111111111/org.hypercerts.collection/proj1" as const;

function makeComment(id: number, text: string, authorDid: Did = ACTOR_DID): CommentItem {
  const isActor = authorDid === ACTOR_DID;
  return {
    uri: `at://${authorDid}/org.hypercerts.context.attachment/comment${id}`,
    cid: `bafyreicomment${id}`,
    rkey: `comment${id}`,
    text,
    createdAt: "2026-06-15T12:00:00.000Z",
    dateLabel: "15 Jun 2026",
    author: {
      did: authorDid,
      handle: isActor ? "alice.example" : "bob.example",
      displayName: isActor ? "Alice" : "Bob",
      description: null,
      avatarUrl: null,
      isOrganization: false,
    },
  };
}

function stubCommentsFetch(options: {
  actor?: Did | null;
  count?: number;
  onThread: (url: string) => Response | Promise<Response>;
}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("/api/comments?") && url.includes("counts=1")) {
        return new Response(
          JSON.stringify({
            actor: options.actor === undefined ? ACTOR_DID : options.actor,
            counts: { [SUBJECT]: options.count ?? 1 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.startsWith("/api/comments?")) {
        return await options.onThread(url);
      }
      return new Response("Not found", { status: 404 });
    }),
  );
}

beforeEach(() => {
  mockPostComment.mockReset();
  mockDeleteComment.mockReset();
  mockToastError.mockReset();
});

describe("RecordComments", () => {
  it("preserves already-loaded comments and shows inline retry when loading earlier comments fails", async () => {
    let page2Attempts = 0;
    stubCommentsFetch({
      count: 2,
      onThread: (url) => {
        if (url.includes("cursor=earlier")) {
          page2Attempts += 1;
          if (page2Attempts === 1) {
            return new Response(JSON.stringify({ message: "Service unavailable" }), {
              status: 503,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({
              items: [makeComment(2, "Earlier watershed note", OTHER_DID)],
              cursor: null,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            items: [makeComment(1, "Latest field update", OTHER_DID)],
            cursor: "earlier",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const { user } = renderWithQuery(<RecordComments subject={SUBJECT} />);

    expect(await screen.findByText("Latest field update")).toBeInTheDocument();

    // Page 2 fails: page 1 comment stays visible alongside inline error and retry button.
    await user.click(screen.getByRole("button", { name: "Load earlier comments" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load earlier comments. Try again.",
    );
    expect(screen.getByText("Latest field update")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load comments right now.")).not.toBeInTheDocument();

    // Clicking Load earlier comments again recovers and appends page 2.
    await user.click(screen.getByRole("button", { name: "Load earlier comments" }));
    expect(await screen.findByText("Earlier watershed note")).toBeInTheDocument();
    expect(screen.getByText("Latest field update")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("validates drafts, prepends posted comments, and keeps the draft on server or network failure", async () => {
    stubCommentsFetch({
      count: 0,
      onThread: () =>
        new Response(JSON.stringify({ items: [], cursor: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    const { user } = renderWithQuery(<RecordComments subject={SUBJECT} />);
    const input = await screen.findByLabelText("Add a comment");
    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();

    // Empty submission shows validation error without invoking the action.
    await user.click(screen.getByRole("button", { name: "Comment" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Write a comment first.");
    expect(mockPostComment).not.toHaveBeenCalled();

    // Server failure displays the error and preserves the typed draft.
    mockPostComment.mockResolvedValueOnce({
      ok: false,
      reason: "unavailable",
      message: "Couldn't post your comment right now.",
    });
    await user.type(input, "Great progress on stream restoration.");
    await user.click(screen.getByRole("button", { name: "Comment" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't post your comment right now.",
    );
    expect(input).toHaveValue("Great progress on stream restoration.");

    // Rejected promise reports an unknown outcome instead of claiming clean failure.
    mockPostComment.mockRejectedValueOnce(new Error("connection dropped"));
    await user.click(screen.getByRole("button", { name: "Comment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't confirm whether the comment was posted. Reload to check.",
    );

    // Subsequent success prepends the comment, clears the draft, and updates the heading count.
    const posted = makeComment(9, "Great progress on stream restoration.", ACTOR_DID);
    mockPostComment.mockResolvedValueOnce({ ok: true, comment: posted, indexed: true });
    await user.click(screen.getByRole("button", { name: "Comment" }));

    expect(await screen.findByText("Great progress on stream restoration.")).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(screen.getByRole("heading", { name: "Comments (1)" })).toBeInTheDocument();
  });

  it("confirms deletion, handles delete errors via toast, and removes the comment on success", async () => {
    const ownComment = makeComment(1, "My own comment", ACTOR_DID);
    const otherComment = makeComment(2, "Someone else's comment", OTHER_DID);

    stubCommentsFetch({
      count: 2,
      onThread: () =>
        new Response(JSON.stringify({ items: [ownComment, otherComment], cursor: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    const { user } = renderWithQuery(<RecordComments subject={SUBJECT} />);
    expect(await screen.findByText("My own comment")).toBeInTheDocument();

    // Only the author's own comment shows a Delete button.
    const deleteButtons = screen.getAllByRole("button", { name: "Delete comment" });
    expect(deleteButtons).toHaveLength(1);

    // Delete failure shows a toast and keeps the comment visible.
    mockDeleteComment.mockResolvedValueOnce({
      ok: false,
      reason: "unavailable",
      message: "Couldn't delete this comment right now.",
    });
    await user.click(deleteButtons[0]);
    const dialog = screen.getByRole("dialog", { name: "Delete this comment?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete comment" }));

    expect(mockToastError).toHaveBeenCalledWith("Couldn't delete this comment right now.");
    expect(screen.getByText("My own comment")).toBeInTheDocument();

    // Confirmed deletion succeeds, removes the comment, and decrements the heading count.
    mockDeleteComment.mockResolvedValueOnce({ ok: true, indexed: true });
    await user.click(within(dialog).getByRole("button", { name: "Delete comment" }));

    expect(screen.queryByText("My own comment")).not.toBeInTheDocument();
    expect(screen.getByText("Someone else's comment")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Comments (1)" })).toBeInTheDocument();
  });
});
