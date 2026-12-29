import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkFeedEntry } from "@/lib/records/feed-grouping";
import type { ActorCard, Page } from "@/server/hypercerts/views";
import { NetworkFeed } from "./network-feed";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/feed",
}));

const VIEWER_DID = "did:plc:viewer11111111111111111";

function makeActor(n: number): ActorCard {
  return {
    did: `did:plc:author${String(n).padStart(20, "0")}`,
    handle: `author${n}.example`,
    displayName: `Author ${n}`,
    description: null,
    avatarUrl: null,
    isOrganization: false,
  };
}

function makeProjectEntry(n: number): NetworkFeedEntry {
  const actor = makeActor(n);
  return {
    kind: "collection",
    uri: `at://${actor.did}/org.hypercerts.collection/proj${n}`,
    actor,
    href: `/author${n}.example/projects/proj${n}`,
    title: `Watershed Project ${n}`,
    summary: `Summary for watershed project ${n}.`,
    meta: null,
    imageUrl: null,
    dateLabel: "15 Jun 2026",
    createdAt: "2026-06-15T12:00:00.000Z",
    engagement: {
      viewerDid: VIEWER_DID,
      reactions: { like: { count: 0, uri: null }, repost: { count: 0, uri: null } },
      comments: 0,
    },
  };
}

/**
 * Installs an IntersectionObserver that immediately reports every observed
 * element as intersecting, matching a sentinel scrolled into the viewport.
 */
function stubImmediateIntersectionObserver() {
  let observeCount = 0;
  let disconnectCount = 0;

  class ImmediateIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin: string;
    readonly scrollMargin = "0px";
    readonly thresholds = [0];
    private readonly cb: IntersectionObserverCallback;
    private readonly isSentinel: boolean;

    constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.cb = cb;
      this.rootMargin = options?.rootMargin ?? "0px";
      this.isSentinel = options?.rootMargin === "200px";
    }

    observe(target: Element) {
      if (this.isSentinel && target.tagName !== "A") observeCount += 1;
      this.cb(
        [{ isIntersecting: true, target } as IntersectionObserverEntry],
        this as IntersectionObserver,
      );
    }

    unobserve() {}

    disconnect() {
      if (this.isSentinel) disconnectCount += 1;
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  vi.stubGlobal("IntersectionObserver", ImmediateIntersectionObserver);
  return {
    getObserveCount: () => observeCount,
    getDisconnectCount: () => disconnectCount,
  };
}

beforeEach(() => {
  mockPush.mockReset();
});

describe("NetworkFeed", () => {
  it("pages past empty results and keeps only one copy of each hourly endorsement group", async () => {
    stubImmediateIntersectionObserver();
    const group = {
      kind: "endorsementGroup",
      key: "hour1",
      actor: makeActor(1),
      subjects: [makeActor(2)],
      total: 27,
      dateLabel: null,
      createdAt: null,
    } as const;
    vi.stubGlobal("fetch", async (url: string) =>
      Response.json(
        url.includes("second")
          ? { items: [group], cursor: "third" }
          : { items: [group, { ...group, key: "hour2", total: 3 }], cursor: null },
      ),
    );
    await act(async () => {
      renderWithQuery(
        <NetworkFeed
          viewer={Promise.resolve({ viewerDid: VIEWER_DID, asGroup: false })}
          evaluators={Promise.resolve([])}
          firstPage={Promise.resolve({ items: [], cursor: "second" })}
        />,
      );
    });
    expect(await screen.findByText(/2 others/)).toBeInTheDocument();
    expect(screen.getAllByText(/26 others/)).toHaveLength(1);
  });

  it("stops automatic IntersectionObserver retries on pagination error and recovers on manual retry", async () => {
    const observer = stubImmediateIntersectionObserver();

    const page1: Page<NetworkFeedEntry> = {
      items: Array.from({ length: 8 }, (_, idx) => makeProjectEntry(idx + 1)),
      cursor: "cursor-page-2",
    };
    const page2: Page<NetworkFeedEntry> = {
      items: [makeProjectEntry(9)],
      cursor: null,
    };

    const feedCalls: string[] = [];
    let attempt = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith("/api/feed")) {
          feedCalls.push(url);
          attempt += 1;
          if (attempt === 1) {
            return new Response(JSON.stringify({ message: "Feed backend unavailable" }), {
              status: 503,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(JSON.stringify(page2), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    let user!: ReturnType<typeof renderWithQuery>["user"];
    await act(async () => {
      ({ user } = renderWithQuery(
        <NetworkFeed
          viewer={Promise.resolve({ viewerDid: VIEWER_DID, asGroup: false })}
          evaluators={Promise.resolve([])}
          firstPage={Promise.resolve(page1)}
        />,
      ));
    });

    // Page 1 renders and the viewport sentinel triggers page 2 once, which fails.
    expect(await screen.findByText("Watershed Project 1")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't load more items. Try again.",
    );

    // Sentinel must NOT keep re-observing and looping after the pagination error.
    expect(feedCalls).toEqual(["/api/feed?cursor=cursor-page-2"]);
    expect(observer.getObserveCount()).toBe(1);
    expect(observer.getDisconnectCount()).toBeGreaterThanOrEqual(1);

    // Manual retry via the Load more button recovers and appends page 2.
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Watershed Project 9")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(feedCalls).toEqual(["/api/feed?cursor=cursor-page-2", "/api/feed?cursor=cursor-page-2"]);
  });

  it("shows the empty error state when initial feed load fails and recovers on Try again", async () => {
    let attempt = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith("/api/feed")) {
          attempt += 1;
          if (attempt === 1) {
            return new Response(JSON.stringify({ message: "Boom" }), {
              status: 500,
              headers: { "content-type": "application/json" },
            });
          }
          const recovered: Page<NetworkFeedEntry> = {
            items: [makeProjectEntry(1)],
            cursor: null,
          };
          return new Response(JSON.stringify(recovered), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    let user!: ReturnType<typeof renderWithQuery>["user"];
    await act(async () => {
      ({ user } = renderWithQuery(
        <NetworkFeed
          viewer={Promise.resolve({ viewerDid: VIEWER_DID, asGroup: false })}
          evaluators={Promise.resolve([])}
          firstPage={Promise.resolve(null)}
        />,
      ));
    });

    expect(await screen.findByText("Couldn't load the feed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Watershed Project 1")).toBeInTheDocument();
  });
});
