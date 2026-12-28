// Reading a cursor-paged list (the Hypercerts API's, CGS's) up to a limit.
import "server-only";

/**
 * Pages from `load`, each from the previous page's cursor, until there are no
 * more or a limit is reached (`pages` read, `items` gathered, or `budgetMs`
 * elapsed). `more` says a limit stopped it with more to read; `outOfTime`,
 * that it was the time, so another try may read further. A cursor that
 * comes back unchanged ends it, so a repeating cursor can't read the same page
 * again.
 */
export async function readPages<T>(
  load: (cursor: string | undefined) => Promise<{ items: T[]; cursor?: string }>,
  limits: { pages?: number; items?: number; budgetMs?: number },
): Promise<{ items: T[]; more: boolean; outOfTime: boolean }> {
  const items: T[] = [];
  let cursor: string | undefined;
  const deadline = limits.budgetMs !== undefined ? Date.now() + limits.budgetMs : Infinity;
  for (let pages = 1; ; pages++) {
    const page = await load(cursor);
    items.push(...page.items);
    if (!page.cursor || page.cursor === cursor) return { items, more: false, outOfTime: false };
    cursor = page.cursor;
    if (pages >= (limits.pages ?? Infinity) || items.length >= (limits.items ?? Infinity)) {
      return { items, more: true, outOfTime: false };
    }
    if (Date.now() >= deadline) return { items, more: true, outOfTime: true };
  }
}
