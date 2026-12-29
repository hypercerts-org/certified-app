// A refreshed or restored timeline must not reuse later pages with old edit rights.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EffectCallback, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: async () => "did:web:viewer.test" }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => null }));
vi.mock("@/server/groups/memberships", () => ({ canPublishForAccount: async () => false }));
vi.mock("@/server/hypercerts/queries", () => ({
  getTimelineForVisit: async () => ({
    items: [{ key: "first", kind: "projectCreated" }],
    cursor: "views_next",
  }),
}));

// Static rendering has no hide lifecycle. Capture the cleanup that Activity runs on hide.
const cleanups: (() => void)[] = [];
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useLayoutEffect: (setup: EffectCallback) => {
    const cleanup = setup();
    if (cleanup) cleanups.push(cleanup);
  },
}));
vi.mock("@/components/feed/event-list", () => ({
  EventList: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/feed/profile-feed", () => ({
  Post: ({ headAction, body }: { headAction?: ReactNode; body?: ReactNode }) => (
    <>
      {headAction}
      {body}
    </>
  ),
  Name: () => null,
}));
vi.mock("@/components/records/update-post-controls", () => ({
  UpdateOwnerMenu: () => "Edit ",
}));
vi.mock("@/components/records/record-context", () => ({
  UpdateBody: ({ update }: { update: { title: string } }) => update.title,
}));
vi.mock("@/components/profile/profile-actions", () => ({ PostShareButton: () => null }));
vi.mock("@/components/social/comments", () => ({
  PostCommentButton: () => null,
  PostCommentThread: () => null,
}));
vi.mock("@/components/social/reaction-button", () => ({ PostReactions: () => null }));

const { RecordTimeline } = await import("./record-timeline");

it("drops later updates on refresh and Back with the same viewer and cursor", async () => {
  const client = new QueryClient();
  const visit = () =>
    RecordTimeline({
      uri: "at://did:web:owner.test/org.hypercerts.collection/one",
      owner: {
        did: "did:web:owner.test",
        handle: "owner.test",
        displayName: "Owner",
        avatarUrl: null,
        description: null,
        isOrganization: true,
      },
      href: "/owner.test/project/one",
      noun: "project",
    });
  const render = (node: ReactNode) =>
    renderToStaticMarkup(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  const first = await visit();
  render(first);
  const [query] = client.getQueryCache().findAll({ queryKey: ["pages"] });
  const uri = "at://did:web:owner.test/org.hypercerts.context.attachment/old";
  const update = { uri, subjects: [], title: "old update" };
  const items = [{ key: uri, kind: "update", update, editable: true }];
  client.setQueryData(query.queryKey, {
    pages: [{ items, cursor: null }],
    pageParams: ["views_next"],
  });
  expect(render(first)).toContain("Edit old update");
  expect(render(await visit())).not.toContain("old update");

  const other = ["pages", "/api/other", "views_next", null];
  client.setQueryData(other, "unrelated");
  cleanups[0]();
  expect(client.getQueryData(query.queryKey)).toBeUndefined();
  expect(client.getQueryData(other)).toBe("unrelated");
  expect(render(first)).not.toContain("old update");
});
