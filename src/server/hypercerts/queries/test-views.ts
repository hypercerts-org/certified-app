// Records as the API answers them, for tests. The API client checks every
// answer against its Lexicon, so a made-up one has to match it too.
import "server-only";

type Fields = Record<string, unknown>;

export const CID = "bafkreie4co62vc6zxwzeiwrlzpupc6f3iaprdvz3q3zcszb6rugrpvgxzu";
const DATE = "2026-12-01T00:00:00Z";

/** What every record's view has: `record` gives its fields, and the URI its account and type. */
function recordView(uri: string, record: Fields) {
  const [, , did, $type] = uri.split("/");
  return { uri, cid: CID, did, indexedAt: DATE, record: { $type, createdAt: DATE, ...record } };
}

export const profileView = (did: string, record: Fields = {}) =>
  recordView(`at://${did}/app.certified.actor.profile/self`, record);

/** An account, with the fields of the profile and organization records it has. */
export function actorView(did: string, has: { profile?: Fields; organization?: Fields } = {}) {
  return {
    did,
    profile: has.profile ? profileView(did, has.profile) : null,
    organization: has.organization
      ? recordView(`at://${did}/app.certified.actor.organization/self`, has.organization)
      : null,
  };
}

function authoredView(uri: string, record: Fields, author?: Parameters<typeof actorView>[1]) {
  const view = recordView(uri, record);
  return { ...view, author: actorView(view.did, author) };
}

export const collectionView = (
  uri: string,
  record: Fields = {},
  author?: Parameters<typeof actorView>[1],
) => authoredView(uri, { title: "Project", ...record }, author);

export const activityView = (uri: string, record: Fields = {}) =>
  authoredView(uri, { title: "Activity", shortDescription: "Work", ...record });

export const evaluationView = (
  uri: string,
  record: Fields = {},
  author?: Parameters<typeof actorView>[1],
) => ({
  ...authoredView(uri, { summary: "Good work", evaluators: [], ...record }, author),
  evaluators: [],
});

const badgeRecord = (record: Fields) => ({ title: "Badge", badgeType: "certificate", ...record });

export const badgeDefinitionView = (uri: string, record: Fields = {}) =>
  authoredView(uri, badgeRecord(record));

/** The badge at `badgeUri` (`badge` gives its fields), awarded to the account `subject`. */
export function badgeAwardView(
  uri: string,
  { subject, badgeUri, badge = {} }: { subject: string; badgeUri: string; badge?: Fields },
) {
  return {
    ...authoredView(uri, {
      badge: { uri: badgeUri, cid: CID },
      subject: { $type: "app.certified.defs#did", did: subject },
    }),
    badge: recordView(badgeUri, badgeRecord(badge)),
    recipientResponse: null,
    responseStatus: "accepted",
  };
}
