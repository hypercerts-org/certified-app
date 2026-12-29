import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EndorseResult, UnendorseResult } from "@/actions/endorsement";
import type { FollowResult, UnfollowResult } from "@/actions/follow";
import { ProjectFollowersButton } from "@/components/social/likes-dialog";
import type { EndorsementRef, FollowRef } from "@/server/hypercerts/views";
import { FollowControl, ShareButton, VisitorActions } from "./profile-actions";

const mockPush = vi.fn();
const mockFollow = vi.fn<(input: { repo: string; subject: string }) => Promise<FollowResult>>();
const mockUnfollow =
  vi.fn<(input: { repo: string; subject: string; uris: string[] }) => Promise<UnfollowResult>>();
const mockEndorse = vi.fn<(input: { repo: string; subject: string }) => Promise<EndorseResult>>();
const mockUnendorse =
  vi.fn<(input: { repo: string; subject: string; uris: string[] }) => Promise<UnendorseResult>>();
const mockToastError = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/actions/follow", () => ({
  follow: (input: { repo: string; subject: string }) => mockFollow(input),
  unfollow: (input: { repo: string; subject: string; uris: string[] }) => mockUnfollow(input),
}));

vi.mock("@/actions/endorsement", () => ({
  endorse: (input: { repo: string; subject: string }) => mockEndorse(input),
  unendorse: (input: { repo: string; subject: string; uris: string[] }) => mockUnendorse(input),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const ACTOR = "did:plc:actor111111111111111111";
const SUBJECT = "did:plc:subject2222222222222222";
const PROJECT = `at://${SUBJECT}/org.hypercerts.collection/project1`;
const FOLLOW_REF: FollowRef = {
  uri: `at://${ACTOR}/app.bsky.graph.follow/follow001`,
  cid: "bafyreifollow1",
};
const ENDORSE_REF: EndorsementRef = {
  uri: `at://${ACTOR}/app.certified.badge.award/endorse001`,
  cid: "bafyreiendorse1",
};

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
  mockFollow.mockReset();
  mockUnfollow.mockReset();
  mockEndorse.mockReset();
  mockUnendorse.mockReset();
  mockToastError.mockReset();
});

describe("FollowControl (OptimisticToggleButton)", () => {
  it("shows the new follower when the followers dialog is opened again after a follow", async () => {
    let names = ["Alice Watershed"];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          items: names.map((displayName) => ({
            actor: { did: `did:plc:${displayName}`, handle: null, displayName, avatarUrl: null },
          })),
          cursor: null,
        }),
      ),
    );
    mockFollow.mockResolvedValue({ ok: true, follow: FOLLOW_REF, indexed: true });
    const { user } = renderWithQuery(
      <>
        <ProjectFollowersButton uri={PROJECT} count={1} />
        <FollowControl subject={PROJECT} path="/project" actor={ACTOR} follow={null} />
      </>,
    );
    await user.click(screen.getByRole("button", { name: "1 follower" }));
    expect(await screen.findByText("Alice Watershed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));

    names = ["Bob Forest", "Alice Watershed"];
    await user.click(screen.getByRole("button", { name: "Follow" }));
    await user.click(screen.getByRole("button", { name: "1 follower" }));

    expect(await screen.findByText("Bob Forest")).toBeInTheDocument();
  });

  it("holds confirmed Following state when indexed: true and rendered prop stays stale, then clears when rendered updates", async () => {
    const pending = deferred<FollowResult>();
    mockFollow.mockReturnValue(pending.promise);
    mockUnfollow.mockResolvedValue({ ok: true, follow: null, indexed: true });

    const { user, rerender } = renderWithQuery(
      <FollowControl subject={SUBJECT} path="/alice.example" actor={ACTOR} follow={null} />,
    );

    await user.click(screen.getByRole("button", { name: "Follow" }));
    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();

    // Even when indexed: true, if the parent has not yet passed a new `follow` prop
    // (for example on page 2+ of a client-fetched list), the button must NOT snap back.
    await act(async () => {
      pending.resolve({ ok: true, follow: FOLLOW_REF, indexed: true });
    });

    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();
    expect(mockFollow).toHaveBeenCalledWith({ repo: ACTOR, subject: SUBJECT });

    // Unfollowing while rendered is still stale passes the newly written follow URI.
    await user.click(screen.getByRole("button", { name: "Following" }));
    expect(await screen.findByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(mockUnfollow).toHaveBeenCalledWith({
      repo: ACTOR,
      subject: SUBJECT,
      uris: [FOLLOW_REF.uri],
    });

    // Once a fresh RSC render passes the updated `follow` prop, it takes precedence cleanly.
    rerender(
      <FollowControl subject={SUBJECT} path="/alice.example" actor={ACTOR} follow={FOLLOW_REF} />,
    );
    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();
  });

  it("shows what the page says once it has caught up, also when that returns to the earlier state", async () => {
    mockFollow.mockResolvedValue({ ok: true, follow: FOLLOW_REF, indexed: true });
    const control = (follow: FollowRef | null) => (
      <FollowControl subject={SUBJECT} path="/alice.example" actor={ACTOR} follow={follow} />
    );
    const { user, rerender } = renderWithQuery(control(null));

    await user.click(screen.getByRole("button", { name: "Follow" }));
    expect(await screen.findByRole("button", { name: "Following" })).toBeInTheDocument();

    // The page catches up, then the account is unfollowed elsewhere.
    rerender(control(FOLLOW_REF));
    rerender(control(null));
    expect(screen.getByRole("button", { name: "Follow" })).toBeInTheDocument();
  });

  it("rolls back optimistic state and shows an error toast on failure or rejection", async () => {
    const first = deferred<FollowResult>();
    mockFollow.mockReturnValueOnce(first.promise);

    const { user } = renderWithQuery(
      <FollowControl subject={SUBJECT} path="/alice.example" actor={ACTOR} follow={null} />,
    );

    await user.click(screen.getByRole("button", { name: "Follow" }));
    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();

    await act(async () => {
      first.resolve({
        ok: false,
        reason: "unavailable",
        message: "Couldn't follow right now. Please try again.",
      });
    });

    expect(screen.getByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith("Couldn't follow right now. Please try again.");

    // Network rejection rolls back and reports an unknown outcome.
    const second = deferred<FollowResult>();
    mockFollow.mockReturnValueOnce(second.promise);
    await user.click(screen.getByRole("button", { name: "Follow" }));
    expect(screen.getByRole("button", { name: "Following" })).toBeInTheDocument();

    await act(async () => {
      second.reject(new Error("offline"));
    });

    expect(screen.getByRole("button", { name: "Follow" })).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith("We couldn't confirm the follow. Reload to check.");
  });

  it("links signed-out visitors to sign-in with returnTo instead of calling follow", () => {
    renderWithQuery(
      <FollowControl subject={SUBJECT} path="/alice.example" actor={null} follow={null} />,
    );

    const link = screen.getByRole("link", { name: "Follow" });
    expect(link).toHaveAttribute("href", "/sign-in?returnTo=%2Falice.example");
    expect(mockFollow).not.toHaveBeenCalled();
  });
});

describe("VisitorActions EndorseControl", () => {
  it("keeps Follow usable when the endorsement state could not be determined", async () => {
    await act(async () => {
      renderWithQuery(
        <VisitorActions
          did={SUBJECT}
          path="/alice.example"
          title="Alice"
          actor={ACTOR}
          follow={null}
          endorsement={Promise.resolve("unavailable" as const)}
        />,
      );
    });
    expect(await screen.findByRole("button", { name: "Endorse unavailable" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Follow" })).toBeEnabled();
  });

  it("holds confirmed Endorsed state when indexed: true with stale rendered prop and rolls back on revoke rejection", async () => {
    mockEndorse.mockResolvedValue({ ok: true, endorsement: ENDORSE_REF, indexed: true });
    mockUnendorse.mockRejectedValue(new Error("timeout"));

    const { user } = renderWithQuery(
      <VisitorActions
        did={SUBJECT}
        path="/alice.example"
        title="Alice"
        actor={ACTOR}
        follow={null}
        endorsement={null}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Endorse" }));

    const endorsed = await screen.findByRole("button", { name: "Endorsed" });
    expect(endorsed).toHaveAttribute("aria-pressed", "true");
    expect(mockEndorse).toHaveBeenCalledWith({ repo: ACTOR, subject: SUBJECT });

    // Attempting to revoke when the network rejects rolls back to Endorsed and warns.
    await user.click(endorsed);
    expect(await screen.findByRole("button", { name: "Endorsed" })).toBeInTheDocument();
    expect(mockUnendorse).toHaveBeenCalledWith({
      repo: ACTOR,
      subject: SUBJECT,
      uris: [ENDORSE_REF.uri],
    });
    expect(mockToastError).toHaveBeenCalledWith(
      "We couldn't confirm revoking the endorsement. Reload to check.",
    );
  });
});

describe("ShareButton", () => {
  it("opens the Share menu on a computer", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const { user } = renderWithQuery(<ShareButton path="/alice.example" title="Alice" />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeInTheDocument();
  });

  it("opens the phone's own share sheet on touch", async () => {
    const share = vi.fn().mockRejectedValue(new Error("closed"));
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share }));
    const { user } = renderWithQuery(<ShareButton path="/project" title="Trees" what="Link" />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(share).toHaveBeenCalledExactlyOnceWith({
      title: "Trees",
      url: new URL("/project", window.location.origin).href,
    });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
