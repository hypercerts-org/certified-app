// Resolve update editing rights separately from the cached public timeline.
import "server-only";
import { didOf } from "@/lib/records/at-uri";
import { mayEditAccount } from "@/server/groups/memberships";
import { getTimelinePage } from "./event-pages";

/** Recheck edit controls outside the public event cache, including on Load more. */
export async function timelineForVisit(uri: string, cursor?: string, viewer?: string) {
  const page = await getTimelinePage(uri, cursor, viewer);
  const authors = new Set(
    page.items.flatMap((item) => (item.kind === "update" ? [didOf(item.update.uri)] : [])),
  );
  const editable = new Map(
    await Promise.all([...authors].map(async (did) => [did, await mayEditAccount(did)] as const)),
  );
  return {
    ...page,
    items: page.items.map((item) =>
      item.kind === "update" ? { ...item, editable: editable.get(didOf(item.update.uri)) } : item,
    ),
  };
}
