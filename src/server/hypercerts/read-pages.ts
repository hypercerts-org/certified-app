// Reading a cursor-paged list (the Hypercerts API's, CGS's) up to a limit.
import "server-only";

const DEFAULT_BUDGET_MS = 15_000;

type PageLoader<T> = (cursor: string | undefined) => Promise<{ items: T[]; cursor?: string }>;

type PageLimitsBase = {
  pages?: number;
  items?: number;
  /** Budget checked between loads (defaults to 15s). Each request has its own timeout. */
  budgetMs?: number;
};

/** Thrown by `readPages(..., { onLimit: "throw" })` when a limit stops paging with more to read. */
export class ReadPagesTruncatedError extends Error {
  readonly reason: "pages" | "items" | "budgetMs" | "cursor";
  readonly pages: number;
  readonly items: number;

  constructor(reason: ReadPagesTruncatedError["reason"], pages: number, items: number) {
    super(`Incomplete paged read (${reason}) after ${pages} pages (${items} items)`);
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
 * A repeated cursor means the upstream stalled; the result is incomplete.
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
  const seen = new Set<string>();
  let cursor: string | undefined;
  const deadline = Date.now() + (limits.budgetMs ?? DEFAULT_BUDGET_MS);
  for (let pages = 1; ; pages++) {
    const page = await load(cursor);
    items.push(...page.items);
    if (!page.cursor) {
      return limits.onLimit === "throw" ? items : { items, more: false, outOfTime: false };
    }
    cursor = page.cursor;
    let reason: ReadPagesTruncatedError["reason"];
    if (seen.has(cursor)) reason = "cursor";
    else if (pages >= (limits.pages ?? Infinity)) reason = "pages";
    else if (items.length >= (limits.items ?? Infinity)) reason = "items";
    else if (Date.now() >= deadline) reason = "budgetMs";
    else {
      seen.add(cursor);
      continue;
    }
    if (limits.onLimit === "throw") throw new ReadPagesTruncatedError(reason, pages, items.length);
    return { items, more: true, outOfTime: reason === "budgetMs" };
  }
}
