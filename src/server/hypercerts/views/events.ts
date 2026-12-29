// Validate the nested display fields of a Views event using the source Lexicons.
import "server-only";
import { jsonToLex, l, type Schema } from "@atproto/lex";
import { org, pub } from "@hypercerts-org/api";
import { getActivityHref, getBadgeHref, getProjectHref } from "@/lib/navigation/routes";
import { getCollectionFromUri, getDidFromUri, getRkeyFromUri } from "@/lib/records/at-uri";
import type { AtUri } from "@/lib/records/identifiers";
import { projection } from "@/server/external/views-response";
import type { FeedLink } from "./feed";

// One bad optional field must not hide the rest of the post.
function parseOptionalField<T>(schema: Schema<T>, raw: unknown) {
  if (raw === undefined) return undefined;
  try {
    const parsed = schema.safeParse(jsonToLex(raw));
    return parsed.success ? parsed.value : undefined;
  } catch {
    // A malformed JSON link can fail decoding before validation.
    return undefined;
  }
}
const definitions = org.hypercerts.defs;
const webUri = l.typedRef(() => definitions.uri);
const image = l.typedUnion([webUri, l.typedRef(() => definitions.smallImage)], true);
const banner = l.typedUnion([webUri, l.typedRef(() => definitions.largeImage)], true);
const file = l.typedUnion([webUri, l.typedRef(() => definitions.smallBlob)], true);
const scope = l.typedUnion(
  [
    l.typedRef(() => org.hypercerts.workscope.cel.main),
    l.typedRef(() => org.hypercerts.claim.activity.workScopeString),
  ],
  true,
);
const description = l.typedUnion(
  [
    l.typedRef(() => definitions.descriptionString),
    l.typedRef(() => pub.leaflet.pages.linearDocument.main),
  ],
  true,
);
const score = l.object({ min: l.string(), max: l.string(), value: l.string() });
const icon = l.blob({});
export function toEventRecord(raw: unknown) {
  const parsed = projection.safeParse(raw);
  if (!parsed.success) return null;
  const record = parsed.value;
  return {
    ...record,
    image: parseOptionalField(image, record.image),
    workScope: parseOptionalField(scope, record.workScope),
    avatar: parseOptionalField(image, record.avatar),
    banner: parseOptionalField(banner, record.banner),
    icon: parseOptionalField(icon, record.icon),
    content: record.content?.flatMap((item) => parseOptionalField(file, item) ?? []),
    score: parseOptionalField(score, record.score),
    activityDescription: parseOptionalField(description, record.description),
  };
}
export type EventRecord = NonNullable<ReturnType<typeof toEventRecord>>;

export function getEventLink(uri: AtUri | undefined, record?: { title?: string }): FeedLink | null {
  if (!uri) return null;
  const title = record?.title?.trim();
  const rkey = getRkeyFromUri(uri);
  switch (getCollectionFromUri(uri)) {
    case "org.hypercerts.collection":
      return {
        href: getProjectHref({ authorDid: getDidFromUri(uri), rkey }),
        title: title || "Project",
      };
    case "org.hypercerts.claim.activity":
      return { href: getActivityHref(uri), title: title || "Activity" };
    case "app.certified.badge.definition":
      return {
        href: getBadgeHref({ ownerDid: getDidFromUri(uri), rkey }),
        title: title || "Badge",
      };
    default:
      return null;
  }
}
