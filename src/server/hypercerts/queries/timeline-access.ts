// Resolve update editing rights separately from the cached public timeline.
import "server-only";
import { getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { canEditAccount } from "@/server/groups/memberships";
import { getTimelinePage } from "./event-pages";

/** Recheck edit controls outside the public event cache, including on Load more. */
export async function getTimelineForVisit(uri: AtUri, cursor?: string, viewer?: Did) {
  const page = await getTimelinePage(uri, cursor, viewer);
  const authors = new Set(
    page.items.flatMap((item) => (item.kind === "update" ? [getDidFromUri(item.update.uri)] : [])),
  );
  const editable = new Map(
    await Promise.all([...authors].map(async (did) => [did, await canEditAccount(did)] as const)),
  );
  return {
    ...page,
    items: page.items.map((item) =>
      item.kind === "update"
        ? { ...item, editable: editable.get(getDidFromUri(item.update.uri)) }
        : item,
    ),
  };
}
