// One ordered page of actions for the workspace's current authorized accounts.
import "server-only";
import { createHash } from "node:crypto";
import { l } from "@atproto/lex";
import { cacheLife, cacheTag } from "next/cache";
import { formatToken, getActorName } from "@/lib/format";
import { getBlobImageUrl } from "@/lib/images/blob-image";
import { getActorHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isListType } from "@/lib/records/lists";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { projection, readAction } from "@/server/external/views-response";
import { callFeed, FeedServiceError, toActorsByDid } from "@/server/external/views-service";
import { tags } from "../cache";
import { formatDate, formatValue, getDidFromUri, getRkeyFromUri, type Page } from "../views";
import { getEventLink } from "../views/events";

export type WorkspaceScope = "all" | "groups" | "personal";

const verbs = {
  project: "Started project",
  activity: "Published activity",
  list: "Created list",
  attachment: "Added attachment to",
  comment: "Commented on",
  update: "Posted update on",
  endorsement: "Endorsed",
  like: "Liked",
  repost: "Reposted",
  evaluation: "Evaluated",
  measurement: "Recorded measurement on",
  badge: "Awarded badge",
  "account-follow": "Followed",
  "project-follow": "Followed project",
};
export type WorkspaceHistoryKind = keyof typeof verbs;
type HistoryLink = { label: string; href: string };
export type WorkspaceHistoryItem = {
  key: string;
  kind: WorkspaceHistoryKind;
  imageUrl: string | null;
  actor?: HistoryLink | null;
  action: string;
  target: HistoryLink | null;
  context: HistoryLink | null;
  snippet: string | null;
  dateLabel: string | null;
};

async function getHistory(
  actors: Did[],
  cursor?: string,
  combined = false,
): Promise<Page<WorkspaceHistoryItem> & { scopeKey: string }> {
  // Views positions are feed-scoped. Never continue from a different membership set.
  const scopeKey = createHash("sha256").update(actors.join(",")).digest("base64url");
  const prefix = `views_${scopeKey}_`;
  if (cursor && (!cursor.startsWith(prefix) || cursor === prefix)) {
    throw new FeedServiceError("Workspace scope changed", 409, "InvalidCursor");
  }
  if (!actors.length) return { items: [], cursor: null, scopeKey };
  const page = await callFeed(
    "certified-workspace",
    undefined,
    { $type: "org.hypercerts.view.certifiedWorkspace#workspaceParams", actors },
    { limit: 25, cursor: cursor?.slice(prefix.length) },
  );
  const cards = toActorsByDid(page.actors);
  const records = new Map<string, ReturnType<typeof projection.parse>>();
  for (const raw of page.records) {
    const parsed = projection.safeParse(raw);
    if (parsed.success) records.set(parsed.value.uri, parsed.value);
  }

  function link(key?: Did | AtUri, parent?: string, list = false): HistoryLink | null {
    if (!key) return null;
    if (l.isDidString(key)) {
      const card = cards.get(key);
      return { label: card ? getActorName(card) : key, href: getActorHref(card ?? key) };
    }
    const record = records.get(key);
    const title = record?.title?.trim();
    if (list || isListType(record?.collectionType))
      return {
        label: title || "a list",
        href: `${getWorkspaceHref(getDidFromUri(key))}/lists/${getRkeyFromUri(key)}`,
      };
    const target = getEventLink(key, record);
    if (target) return { label: target.title, href: target.href };
    return {
      label: title || (record?.contentType === "comment" ? "a comment" : "a record"),
      href: parent ?? getActorHref(getDidFromUri(key)),
    };
  }

  const items = page.feed.map((raw): WorkspaceHistoryItem => {
    const row = readAction(raw);
    const {
      uri,
      actor: { did },
    } = row;
    if (!actors.includes(did) || !Object.hasOwn(verbs, row.kind))
      throw new Error("Invalid workspace action in Views response");
    const kind = row.kind as WorkspaceHistoryKind;
    const own = kind === "project" || kind === "activity" || kind === "list";
    const subject = row.subject?.did ?? row.subject?.uri;
    const context = row.context?.uri;
    const key = own ? uri : kind === "badge" ? context : subject;
    const parentKey = kind === "badge" ? subject : kind === "endorsement" ? undefined : context;
    const parent = link(parentKey);
    const target = link(key, parent?.href, kind === "list");
    const record = records.get(uri);
    const { title, shortDescription } = record ?? {};
    const text =
      kind === "measurement"
        ? [
            formatToken(title ?? ""),
            [formatValue(record?.value ?? ""), record?.unit].filter(Boolean).join(" "),
          ]
            .filter(Boolean)
            .join(": ")
        : kind === "comment"
          ? shortDescription || title
          : own
            ? null
            : title || shortDescription;
    const imageKey = parentKey ?? key ?? "";
    const icon = kind === "badge" && context ? records.get(context)?.iconCid : undefined;
    return {
      key: uri,
      kind,
      action: target ? verbs[kind] : verbs[kind].replace(/ (on|to)$/, ""),
      ...(combined && { actor: link(did) }),
      target,
      context: parent,
      dateLabel: formatDate(row.sortAt),
      imageUrl:
        icon && context
          ? getBlobImageUrl(getDidFromUri(context), icon, "thumbnail")
          : (cards.get(imageKey)?.avatarUrl ?? signImageProxyUrl(records.get(imageKey)?.imageUrl)),
      snippet: text?.replace(/\s+/g, " ").trim().slice(0, 140) || null,
    };
  });
  return { items, cursor: page.cursor ? prefix + page.cursor : null, scopeKey };
}

const historyTags = [
  tags.feed,
  tags.actorLikes,
  tags.actorReposts,
  tags.actor,
  tags.projects,
  tags.activities,
];

// Only public actions are shared. Access and memberships are resolved before
// this call on every visit; the complete sorted scope and link mode key it.
async function getFirstHistoryPage(actors: Did[], combined: boolean) {
  "use cache";
  cacheLife({ stale: 0, revalidate: 15, expire: 60 });
  for (const actor of actors) cacheTag(...historyTags.map((tag) => tag(actor)));
  return getHistory(actors, undefined, combined);
}

function getWorkspaceHistoryPage(actors: Did[], cursor: string | undefined, combined: boolean) {
  // Keep pagination live and never drop invalidation tags for a large workspace.
  return cursor || actors.length * historyTags.length > 128
    ? getHistory(actors, cursor, combined)
    : getFirstHistoryPage(actors, combined);
}

export function getWorkspaceHistory(did: Did, cursor?: string) {
  return getWorkspaceHistoryPage([did], cursor, false);
}

export function getCombinedWorkspaceHistory(
  did: Did,
  groupDids: readonly Did[],
  cursor?: string,
  scope: WorkspaceScope = "all",
) {
  if (scope === "personal") return getWorkspaceHistory(did, cursor);
  const groups = [...new Set(groupDids.filter((group) => group && group !== did))].sort();
  return getWorkspaceHistoryPage(scope === "groups" ? groups : [did, ...groups], cursor, true);
}
