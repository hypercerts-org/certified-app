// Reading a cursor-paged list (the Hypercerts API's, CGS's) up to a limit.
import "server-only";

const DEFAULT_BUDGET_MS = 15_000;

type PageLoader<T> = (cursor: string | undefined) => Promise<{ items: T[]; cursor?: string }>;

type PageLimitsBase = {
  pages?: number;
  items?: number;
  /** Wall-clock ceiling in ms before stopping with a cursor still set (defaults to 15s). */
  budgetMs?: number;
};

/** Thrown by `readPages(..., { onLimit: "throw" })` when a limit stops paging with more to read. */
export class ReadPagesTruncatedError extends Error {
  readonly reason: "pages" | "items" | "budgetMs";
  readonly pages: number;
  readonly items: number;

  constructor(reason: "pages" | "items" | "budgetMs", pages: number, items: number) {
    super(
      reason === "budgetMs"
        ? `Paged read timed out after ${pages} pages (${items} items) with more remaining`
        : `Paged read truncated by ${reason} limit after ${pages} pages (${items} items)`,
    );
    this.name = "ReadPagesTruncatedError";
    this.reason = reason;
    this.pages = pages;
    this.items = items;
  }
}

/**
 * Pages from `load`, each from the previous page's cursor, until there are no
 * more or a limit is reached (`pages` read, `items` gathered, or `budgetMs`
 * elapsed, defaulting to 15s). Callers must specify `onLimit`:
 * - `"throw"` rejects with {@link ReadPagesTruncatedError} on truncation and
 *   resolves to the complete `items` array otherwise.
 * - `"return-truncated"` resolves to `{ items, more, outOfTime }` so callers
 *   can handle partial results explicitly (`outOfTime` means `budgetMs` stopped
 *   it, so another try may read further).
 * A cursor that comes back unchanged ends it, so a repeating cursor can't read
 * the same page again.
 */
export async function readPages<T>(
  load: PageLoader<T>,
  limits: PageLimitsBase & { onLimit: "throw" },
): Promise<T[]>;
export async function readPages<T>(
  load: PageLoader<T>,
  limits: PageLimitsBase & { onLimit: "return-truncated" },
): Promise<{ items: T[]; more: boolean; outOfTime: boolean }>;
export async function readPages<T>(
  load: PageLoader<T>,
  limits: PageLimitsBase & { onLimit: "throw" | "return-truncated" },
): Promise<T[] | { items: T[]; more: boolean; outOfTime: boolean }> {
  const items: T[] = [];
  let cursor: string | undefined;
  const deadline = Date.now() + (limits.budgetMs ?? DEFAULT_BUDGET_MS);
  for (let pages = 1; ; pages++) {
    const page = await load(cursor);
    items.push(...page.items);
    if (!page.cursor || page.cursor === cursor) {
      return limits.onLimit === "throw" ? items : { items, more: false, outOfTime: false };
    }
    cursor = page.cursor;
    const hitPages = pages >= (limits.pages ?? Infinity);
    const hitItems = items.length >= (limits.items ?? Infinity);
    if (hitPages || hitItems) {
      if (limits.onLimit === "throw") {
        throw new ReadPagesTruncatedError(hitPages ? "pages" : "items", pages, items.length);
      }
      return { items, more: true, outOfTime: false };
    }
    if (Date.now() >= deadline) {
      if (limits.onLimit === "throw") {
        throw new ReadPagesTruncatedError("budgetMs", pages, items.length);
      }
      return { items, more: true, outOfTime: true };
    }
  }
}
