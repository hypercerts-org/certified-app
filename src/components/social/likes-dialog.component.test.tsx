import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ActorCard } from "@/server/hypercerts/views";
import { ProjectFollowersButton, ReactorsDialog } from "./likes-dialog";

const SUBJECT = "at://did:plc:author11111111111111111/org.hypercerts.claim.activity/act001";

function actor(id: number, name: string): ActorCard {
  return {
    did: `did:plc:user${String(id).padStart(20, "0")}`,
    handle: `user${id}.example`,
    displayName: name,
    description: null,
    avatarUrl: null,
    isOrganization: false,
  };
}

describe("ReactorsDialog", () => {
  it("preserves already-loaded actors and shows inline retry when loading page 2 fails", async () => {
    let page2Attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes("cursor=page-2")) {
          page2Attempts += 1;
          if (page2Attempts === 1) {
            return new Response(JSON.stringify({ message: "Temporary outage" }), {
              status: 503,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({
              items: [actor(2, "Bob Steward")],
              cursor: null,
              total: 2,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            items: [actor(1, "Alice Watershed")],
            cursor: "page-2",
            total: 2,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const { user } = renderWithQuery(
      <ReactorsDialog kind="like" open onClose={vi.fn()} subject={SUBJECT} />,
    );

    const dialog = screen.getByRole("dialog", { name: "Liked by" });
    expect(await within(dialog).findByText("Alice Watershed")).toBeInTheDocument();

    // Trigger page 2 failure: page 1 actor stays visible alongside inline pagination error.
    await user.click(within(dialog).getByRole("button", { name: "Load more" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Couldn't load more likes. Try again.",
    );
    expect(within(dialog).getByText("Alice Watershed")).toBeInTheDocument();
    expect(within(dialog).queryByText("Couldn't load likes right now.")).not.toBeInTheDocument();

    // Retrying page 2 succeeds and appends Bob without losing Alice.
    await user.click(within(dialog).getByRole("button", { name: "Load more" }));
    expect(await within(dialog).findByText("Bob Steward")).toBeInTheDocument();
    expect(within(dialog).getByText("Alice Watershed")).toBeInTheDocument();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("shows the full error fallback on initial failure and recovers via Try again", async () => {
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response(JSON.stringify({ message: "Unavailable" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            items: [actor(1, "Alice Watershed")],
            cursor: null,
            total: 1,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const { user } = renderWithQuery(
      <ReactorsDialog kind="repost" open onClose={vi.fn()} subject={SUBJECT} />,
    );

    const dialog = screen.getByRole("dialog", { name: "Reposted by" });
    expect(await within(dialog).findByText("Couldn't load reposts right now.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(await within(dialog).findByText("Alice Watershed")).toBeInTheDocument();
  });

  it("opens lazily from ProjectFollowersButton and renders empty state when there are no followers", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ items: [], cursor: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { user } = renderWithQuery(<ProjectFollowersButton uri={SUBJECT} count={0} />);
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "0 followers" }));
    const dialog = screen.getByRole("dialog", { name: "Followers" });
    expect(await within(dialog).findByText("No followers yet.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
