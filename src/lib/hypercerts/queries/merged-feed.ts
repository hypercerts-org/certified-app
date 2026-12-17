// What the merged feeds share: an account's profile feed and its workspace
// trail each read several sources a page at a time, newest first, and merge
// them by time. Their cursor keeps where each source stopped.
import "server-only";

/** Where each source stopped: the page it is reading (null: the first) and how far into it. */
export type MergedFeedState<S extends string> = Partial<
  Record<S, { c: string | null; o: number } | "done">
>;

export function encodeMergedCursor(state: MergedFeedState<string>): string {
  return Buffer.from(JSON.stringify(state)).toString("base64url");
}

const MAX_SOURCE_CURSOR_LENGTH = 512;
const MAX_SOURCE_OFFSET = 1_000;

/** The state a cursor holds for `sources`, or null when there is none or it is malformed. */
export function decodeMergedCursor<S extends string>(
  cursor: string | undefined,
  sources: readonly S[],
): MergedFeedState<S> | null {
  if (!cursor || cursor.length > 4096) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const raw = parsed as Record<string, unknown>;
    const out: MergedFeedState<S> = {};
    for (const source of sources) {
      const entry = Object.hasOwn(raw, source) ? raw[source] : undefined;
      if (entry === undefined) continue;
      if (entry === "done") {
        out[source] = "done";
      } else if (
        entry &&
        typeof entry === "object" &&
        !Array.isArray(entry) &&
        ((entry as { c?: unknown }).c === null ||
          (typeof (entry as { c?: unknown }).c === "string" &&
            (entry as { c: string }).c.length <= MAX_SOURCE_CURSOR_LENGTH)) &&
        typeof (entry as { o?: unknown }).o === "number" &&
        Number.isInteger((entry as { o: number }).o) &&
        (entry as { o: number }).o >= 0 &&
        (entry as { o: number }).o <= MAX_SOURCE_OFFSET
      ) {
        out[source] = { c: (entry as { c: string | null }).c, o: (entry as { o: number }).o };
      } else {
        return null;
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

/** A record's date as an event's time, 0 when it has none. */
export function timeOf(value: unknown): number {
  const time = typeof value === "string" ? new Date(value).getTime() : Number.NaN;
  return Number.isNaN(time) ? 0 : time;
}
