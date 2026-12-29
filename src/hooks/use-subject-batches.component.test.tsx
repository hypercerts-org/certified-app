import { QueryClient } from "@tanstack/react-query";
import { FIXED_NOW_MS } from "@test/clock";
import { buildMalformed } from "@test/malformed";
import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";
import { useSubjectBatches } from "@/hooks/use-subject-batches";
import {
  type CommentsBatchResponse,
  type FeedBatchData,
  getCommentsBatchQueryOptions,
} from "@/lib/query-keys";
import type { AtUri } from "@/lib/records/identifiers";

function jsonResponse(body: CommentsBatchResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function SubjectCounts({
  subjects,
  feed,
  extraLookup,
}: {
  subjects: AtUri[];
  feed?: FeedBatchData;
  extraLookup?: AtUri;
}) {
  const resultOf = useSubjectBatches(subjects, (batch) =>
    getCommentsBatchQueryOptions(batch, feed),
  );
  const extra = extraLookup ? resultOf(extraLookup) : undefined;
  const displayed = Array.from(new Set(subjects.filter(Boolean)));

  return (
    <div>
      <ul>
        {displayed.map((subject) => {
          const result = resultOf(subject);
          const text = result?.isError
            ? "error"
            : result?.data
              ? String(result.data.counts[subject] ?? 0)
              : "loading";
          return (
            <li key={subject}>
              {subject}: {text}
            </li>
          );
        })}
      </ul>
      {extraLookup && <p>extra: {extra === undefined ? "missing" : "present"}</p>}
    </div>
  );
}

function makeSubject(index: number): AtUri {
  return `at://did:plc:alice/org.hypercerts.claim.activity/rec-${String(index).padStart(3, "0")}`;
}

describe("useSubjectBatches", () => {
  it("chunks >50 subjects into sorted batches of 50 and resolves every subject", async () => {
    const requestedBatches: string[][] = [];
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = new URL(String(input), "http://localhost");
      const batch = url.searchParams.getAll("subjects");
      requestedBatches.push(batch);
      const counts = Object.fromEntries(batch.map((uri, idx) => [uri, idx + 1]));
      return Promise.resolve(jsonResponse({ actor: null, counts }));
    });
    vi.stubGlobal("fetch", fetchMock);

    // Reverse order + duplicate + empty string to verify sorting and deduplication.
    const subjects = Array.from({ length: 65 }, (_, i) => makeSubject(64 - i));
    subjects.push(makeSubject(0), buildMalformed(""));

    renderWithQuery(
      <SubjectCounts
        subjects={subjects}
        extraLookup="at://did:plc:alice/org.hypercerts.claim.activity/unknown"
      />,
    );

    expect(await screen.findByText(`${makeSubject(0)}: 1`)).toBeInTheDocument();
    expect(await screen.findByText(`${makeSubject(64)}: 15`)).toBeInTheDocument();
    expect(screen.getByText("extra: missing")).toBeInTheDocument();

    expect(requestedBatches).toHaveLength(2);
    expect(requestedBatches[0]).toHaveLength(50);
    expect(requestedBatches[1]).toHaveLength(15);
    expect(requestedBatches[0]?.[0]).toBe(makeSubject(0));
    expect(requestedBatches[0]?.[49]).toBe(makeSubject(49));
    expect(requestedBatches[1]?.[0]).toBe(makeSubject(50));
    expect(requestedBatches[1]?.[14]).toBe(makeSubject(64));
  });

  it("appends new batches for later pages without refetching prior chunks", async () => {
    const requestedBatches: string[][] = [];
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = new URL(String(input), "http://localhost");
      const batch = url.searchParams.getAll("subjects");
      requestedBatches.push(batch);
      const counts = Object.fromEntries(batch.map((uri) => [uri, batch.length * 10]));
      return Promise.resolve(jsonResponse({ actor: null, counts }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });

    const page1 = [makeSubject(1), makeSubject(2), makeSubject(3)];
    const page2 = [...page1, makeSubject(4), makeSubject(5)];

    const { rerender } = renderWithQuery(<SubjectCounts subjects={page1} />, { queryClient });

    expect(await screen.findByText(`${makeSubject(1)}: 30`)).toBeInTheDocument();
    expect(requestedBatches).toEqual([page1]);

    rerender(<SubjectCounts subjects={page2} />);

    expect(await screen.findByText(`${makeSubject(4)}: 20`)).toBeInTheDocument();
    expect(screen.getByText(`${makeSubject(1)}: 30`)).toBeInTheDocument();
    expect(screen.getByText(`${makeSubject(5)}: 20`)).toBeInTheDocument();
    expect(requestedBatches).toEqual([page1, [makeSubject(4), makeSubject(5)]]);
  });

  it("shows a reload toast and suppresses stale data across all subjects on 409 viewer mismatch", async () => {
    const errorToast = vi.spyOn(toast, "error").mockImplementation(() => "");
    const subject1 = makeSubject(1);
    const subject2 = makeSubject(2);

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = new URL(String(input), "http://localhost");
      const batch = url.searchParams.getAll("subjects");
      if (batch.includes(subject2)) {
        // Different actor returned by server triggers HttpError(409) in fetchBatch.
        return Promise.resolve(jsonResponse({ actor: "did:plc:bob", counts: { [subject2]: 7 } }));
      }
      return Promise.resolve(jsonResponse({ actor: "did:plc:alice", counts: { [subject1]: 4 } }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const feed: FeedBatchData = {
      actor: "did:plc:alice",
      rows: new Map(),
      updatedAt: FIXED_NOW_MS,
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });

    const { rerender } = renderWithQuery(<SubjectCounts subjects={[subject1]} feed={feed} />, {
      queryClient,
    });
    expect(await screen.findByText(`${subject1}: 4`)).toBeInTheDocument();
    expect(errorToast).not.toHaveBeenCalled();

    rerender(<SubjectCounts subjects={[subject1, subject2]} feed={feed} />);

    // Both the failed batch and the previously succeeded batch must report error (no stale writes).
    expect(await screen.findByText(`${subject2}: error`)).toBeInTheDocument();
    expect(screen.getByText(`${subject1}: error`)).toBeInTheDocument();

    expect(errorToast).toHaveBeenCalledWith(
      "Your account changed. Reload the page to continue.",
      expect.objectContaining({
        id: "engagement-viewer-changed",
        action: expect.objectContaining({
          label: "Reload",
          onClick: expect.any(Function),
        }),
      }),
    );
  });
});
