// What endorsing from a profile, a workspace and a list share: the badge an
// endorsement awards, the pages it changes, and endorsing several accounts.
import "server-only";

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { awardBadge } from "@hypercerts-org/sdk/badge";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { tags } from "@/server/hypercerts/cache";
import { isBadgeAwardIndexed } from "@/server/hypercerts/queries";
import { ENDORSEMENT_BADGE_TYPE, PLAIN_ENDORSEMENT } from "@/server/hypercerts/views";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import {
  findEndorsementDefinition,
  type ReadRepository,
} from "@/server/hypercerts/write/repo-reads";
import { getSdkContext, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { logError } from "@/server/telemetry/log";

/** The badge to award: the account's own at `uri`, or a new one when it has none yet. */
export const toEndorsementBadge = (uri: AtUri | null) =>
  uri ? { uri } : { title: PLAIN_ENDORSEMENT, badgeType: ENDORSEMENT_BADGE_TYPE };

/**
 * Cache tags `actor`'s endorsements of `subjects` change: what shows them, all
 * the accounts' pages and the badges' pages.
 */
export function getEndorsementTags(
  actor: Did,
  subjects: Did[],
  badges: (AtUri | null | undefined)[],
): string[] {
  return [
    tags.badges(actor),
    ...[...new Set(badges)].flatMap((uri) => (uri ? [tags.badge(uri)] : [])),
    ...[actor, ...subjects].flatMap((did) => [tags.endorsements(did), tags.feed(did)]),
  ];
}

// upstream: sdk-awards-as-items
/**
 * Endorses `subjects` one after another and returns the awards' URIs. When one
 * fails, the rest are left out: fewer URIs than subjects. Throws when the first
 * fails, since nothing was written.
 */
export async function endorseAll(
  session: OAuthSession,
  repository: ReadRepository,
  subjects: l.DidString[],
): Promise<AtUri[]> {
  const context = await getSdkContext(session);
  const writeOptions = getWriteOptions(session, repository.did);
  const uris: AtUri[] = [];
  let badge = await findEndorsementDefinition(repository);
  try {
    for (const did of subjects) {
      const award = await awardBadge(
        context,
        { definition: toEndorsementBadge(badge), subject: { did } },
        writeOptions,
      );
      badge = award.definition.uri;
      uris.push(award.uri);
    }
  } catch (err) {
    if (uris.length === 0) throw err;
    logError("[write] endorsing several accounts stopped partway", err, { written: uris.length });
  }
  await waitAndExpire(
    async () => (await Promise.all(uris.map(isBadgeAwardIndexed))).every(Boolean),
    getEndorsementTags(repository.did, subjects.slice(0, uris.length), [badge]),
  );
  return uris;
}
