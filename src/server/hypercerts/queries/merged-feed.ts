// What the merged feeds share: an account's profile feed and its workspace
// history each read several sources a page at a time, newest first, and merge
// them by time. Their cursor keeps where each source stopped.
import "server-only";

/** Where a source stopped: the page it is reading (null: the first) and how far into it. */
type SourcePosition = { c: string | null; o: number } | "done";

/** Where each source stopped. */
export type MergedFeedState<S extends string> = Partial<Record<S, SourcePosition>>;

export function encodeMergedCursor(state: MergedFeedState<string>): string {
  return Buffer.from(JSON.stringify(state)).toString("base64url");
}

const MAX_SOURCE_CURSOR_LENGTH = 512;
const MAX_SOURCE_OFFSET = 1_000;

/** One source's position from a cursor, or null when it is malformed. */
export function parseSourcePosition(
  entry: unknown,
  maxCursorLength = MAX_SOURCE_CURSOR_LENGTH,
): SourcePosition | null {
  if (entry === "done") return "done";
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const { c, o } = entry as { c?: unknown; o?: unknown };
  if (c !== null && (typeof c !== "string" || c.length === 0 || c.length > maxCursorLength)) {
    return null;
  }
  if (typeof o !== "number" || !Number.isInteger(o) || o < 0 || o > MAX_SOURCE_OFFSET) {
    return null;
  }
  return { c, o };
}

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
    const state: MergedFeedState<S> = {};
    for (const source of sources) {
      const entry = Object.hasOwn(raw, source) ? raw[source] : undefined;
      if (entry === undefined) continue;
      const position = parseSourcePosition(entry);
      if (!position) return null;
      state[source] = position;
    }
    return Object.keys(state).length > 0 ? state : null;
  } catch {
    return null;
  }
}

/** A record's date as an event's time, 0 when it has none. */
export function timeOf(value: unknown): number {
  const time = typeof value === "string" ? new Date(value).getTime() : Number.NaN;
  return Number.isNaN(time) ? 0 : time;
}
