import { QueryClient } from "@tanstack/react-query";
import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { Activity, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import type { Page } from "@/server/hypercerts/views";

type Item = { id: string; title: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function CursorList({
  initial,
  revision,
  retention,
}: {
  initial: Page<Item>;
  revision?: string;
  retention?: "navigation" | "visit";
}) {
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    (cursor) => `/api/items?cursor=${encodeURIComponent(cursor)}`,
    (item) => item.id,
    revision,
    retention,
  );

  return (
    <div>
      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.title}</li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      {hasMore && (
        <button type="button" onClick={loadMore} disabled={loading}>
          {loading ? "Loading..." : "Load more"}
        </button>
      )}
    </div>
  );
}

function ActivityHost({ initial, revision }: { initial: Page<Item>; revision: string }) {
  const [visible, setVisible] = useState(true);
  return (
    <div>
      <button type="button" onClick={() => setVisible((v) => !v)}>
        {visible ? "Hide page" : "Restore page"}
      </button>
      <Activity mode={visible ? "visible" : "hidden"}>
        <CursorList initial={initial} revision={revision} retention="visit" />
      </Activity>
    </div>
  );
}

function createPersistentQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
    },
  });
}

describe("useCursorPages", () => {
  it("renders the server initial page without fetching and loads subsequent pages by cursor", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "3", title: "Gamma" }], cursor: "c2" }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: "4", title: "Delta" }], cursor: null }));
    vi.stubGlobal("fetch", fetchMock);

    const { user } = renderWithQuery(
      <CursorList
        initial={{
          items: [
            { id: "1", title: "Alpha" },
            { id: "2", title: "Beta" },
          ],
          cursor: "c1",
        }}
      />,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual(["Alpha", "Beta"]);

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Gamma")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/items?cursor=c1",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Delta")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/items?cursor=c2",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("hides Load more immediately when the initial page has no cursor", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    renderWithQuery(<CursorList initial={{ items: [{ id: "1", title: "Only" }], cursor: null }} />);

    expect(screen.getByText("Only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deduplicates overlapping items across pages by keyOf, keeping the first occurrence", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        items: [
          { id: "1", title: "Alpha (duplicate from page 2)" },
          { id: "3", title: "Gamma" },
        ],
        cursor: null,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { user } = renderWithQuery(
      <CursorList
        initial={{
          items: [
            { id: "1", title: "Alpha" },
            { id: "2", title: "Beta" },
          ],
          cursor: "c1",
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Gamma")).toBeInTheDocument();

    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
  });

  it("shows the reload message and hides Load more on 409 expired cursor", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({}, 409));
    vi.stubGlobal("fetch", fetchMock);

    const { user } = renderWithQuery(
      <CursorList initial={{ items: [{ id: "1", title: "Alpha" }], cursor: "stale" }} />,
    );

    await user.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This list changed. Reload the page to start again.",
    );
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("surfaces non-409 fetch errors and allows retrying Load more", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: "2", title: "Recovered" }], cursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { user } = renderWithQuery(
      <CursorList initial={{ items: [{ id: "1", title: "Alpha" }], cursor: "c1" }} />,
    );

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("/api/items?cursor=c1 failed (500)");

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Recovered")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("starts fresh when the server revision changes", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: "2", title: "Old Page 2" }], cursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const initialV1: Page<Item> = { items: [{ id: "1", title: "V1" }], cursor: "c1" };
    const initialV2: Page<Item> = { items: [{ id: "10", title: "V2" }], cursor: "c1" };

    const { user, rerender } = renderWithQuery(<CursorList initial={initialV1} revision="rev-1" />);

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Old Page 2")).toBeInTheDocument();

    rerender(<CursorList initial={initialV2} revision="rev-2" />);
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual(["V2"]);
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
  });

  it("retains loaded pages across unmount/remount under default navigation retention", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: "2", title: "Cached Page 2" }], cursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = createPersistentQueryClient();
    const initial: Page<Item> = { items: [{ id: "1", title: "Alpha" }], cursor: "c1" };

    const first = renderWithQuery(<CursorList initial={initial} retention="navigation" />, {
      queryClient,
    });
    await first.user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Cached Page 2")).toBeInTheDocument();
    first.unmount();

    renderWithQuery(<CursorList initial={initial} retention="navigation" />, { queryClient });
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual([
      "Alpha",
      "Cached Page 2",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops cached pages on unmount under visit retention", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: "2", title: "Private Page 2" }], cursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = createPersistentQueryClient();
    const initial: Page<Item> = { items: [{ id: "1", title: "Alpha" }], cursor: "c1" };

    const first = renderWithQuery(
      <CursorList initial={initial} revision="rev-1" retention="visit" />,
      { queryClient },
    );
    await first.user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Private Page 2")).toBeInTheDocument();
    first.unmount();

    renderWithQuery(<CursorList initial={initial} revision="rev-1" retention="visit" />, {
      queryClient,
    });
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual(["Alpha"]);
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
  });

  it("drops cached pages when a React Activity hides under visit retention", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: "2", title: "Hidden Page 2" }], cursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = createPersistentQueryClient();
    const initial: Page<Item> = { items: [{ id: "1", title: "Alpha" }], cursor: "c1" };

    const { user } = renderWithQuery(<ActivityHost initial={initial} revision="rev-1" />, {
      queryClient,
    });

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Hidden Page 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide page" }));
    await user.click(screen.getByRole("button", { name: "Restore page" }));

    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toEqual(["Alpha"]);
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
  });

  it("cancels an in-flight page read when unmounting under visit retention", async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = createPersistentQueryClient();
    const { user, unmount } = renderWithQuery(
      <CursorList
        initial={{ items: [{ id: "1", title: "Alpha" }], cursor: "c1" }}
        revision="rev-1"
        retention="visit"
      />,
      { queryClient },
    );

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("button", { name: "Loading..." })).toBeDisabled();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
