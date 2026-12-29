// Records as the API answers them, for tests. The API client checks every
// answer against its Lexicon, so a made-up one has to match it too.
import "server-only";

import { getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri, Did } from "@/lib/records/identifiers";

type Fields = Record<string, unknown>;

export const CID = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";
const DATE = "2026-12-01T00:00:00Z";

/** What every record's view has: `record` gives its fields, and the URI its account and type. */
function buildRecordView(uri: AtUri, record: Fields) {
  const [, , , $type] = uri.split("/");
  const did = getDidFromUri(uri);
  return { uri, cid: CID, did, indexedAt: DATE, record: { $type, createdAt: DATE, ...record } };
}

export const buildProfileView = (did: Did, record: Fields = {}) =>
  buildRecordView(`at://${did}/app.certified.actor.profile/self`, record);

/** An account, with the fields of the profile and organization records it has. */
export function buildActorView(did: Did, has: { profile?: Fields; organization?: Fields } = {}) {
  return {
    did,
    profile: has.profile ? buildProfileView(did, has.profile) : null,
    organization: has.organization
      ? buildRecordView(`at://${did}/app.certified.actor.organization/self`, has.organization)
      : null,
  };
}

function buildAuthoredView(
  uri: AtUri,
  record: Fields,
  author?: Parameters<typeof buildActorView>[1],
) {
  const view = buildRecordView(uri, record);
  return { ...view, author: buildActorView(view.did, author) };
}

export const buildCollectionView = (
  uri: AtUri,
  record: Fields = {},
  author?: Parameters<typeof buildActorView>[1],
) => buildAuthoredView(uri, { title: "Project", ...record }, author);

export const buildActivityView = (uri: AtUri, record: Fields = {}) =>
  buildAuthoredView(uri, { title: "Activity", shortDescription: "Work", ...record });

export const buildEvaluationView = (
  uri: AtUri,
  record: Fields = {},
  author?: Parameters<typeof buildActorView>[1],
) => ({
  ...buildAuthoredView(uri, { summary: "Good work", evaluators: [], ...record }, author),
  evaluators: [],
});

const buildBadgeRecord = (record: Fields) => ({
  title: "Badge",
  badgeType: "certificate",
  ...record,
});

export const buildBadgeDefinitionView = (uri: AtUri, record: Fields = {}) =>
  buildAuthoredView(uri, buildBadgeRecord(record));

/** The badge at `badgeUri` (`badge` gives its fields), awarded to the account `subject`. */
export function buildBadgeAwardView(
  uri: AtUri,
  { subject, badgeUri, badge = {} }: { subject: string; badgeUri: AtUri; badge?: Fields },
) {
  return {
    ...buildAuthoredView(uri, {
      badge: { uri: badgeUri, cid: CID },
      subject: { $type: "app.certified.defs#did", did: subject },
    }),
    badge: buildRecordView(badgeUri, buildBadgeRecord(badge)),
    recipientResponse: null,
    responseStatus: "accepted",
  };
}
