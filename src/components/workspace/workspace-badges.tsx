// Workspace → Badges, in two tabs: Received (badges others awarded the
// account, awaiting its response first, each with Accept/Reject) and Awarded
// (the badges it created or gave, grouped by badge with Award + reaction
// dropdowns). Both tabs use the same framed badge-row panel so badges stay
// visually consistent across Received and Awarded.

import { Button, Card } from "@hypercerts-org/ui-react";
import { Badge, Plus } from "@hypercerts-org/ui-react/icons";
import { BadgeAwardReactions } from "@/components/badges/badge-award-reactions";
import { AwardBadgeDialog, BadgeResponseButtons } from "@/components/badges/badge-dialogs";
import { BadgeIcon, BadgeList } from "@/components/badges/badges";
import { SECTION_ACTION } from "@/components/ui/button-roles";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { formatCount } from "@/lib/format";
import { getBadgeHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type { AwardedBadge } from "@/server/hypercerts/queries";
import type { BadgeCard, BadgeDetail } from "@/server/hypercerts/views";

const RESPONSE_KIND = {
  unanswered: "awaiting",
  accepted: "accepted",
  rejected: "rejected",
} as const;

const getDefinitionUri = (badge: Pick<BadgeCard, "ownerDid" | "rkey">): AtUri =>
  `at://${badge.ownerDid}/app.certified.badge.definition/${badge.rkey}`;

/**
 * Badges others awarded the account, in a framed panel matching Awarded:
 * awaiting response first (Accept or Reject), then accepted, then rejected.
 */
export function ReceivedBadges({ repo, badges }: { repo: Did; badges: BadgeCard[] }) {
  if (badges.length === 0) {
    return (
      <Empty
        icon={Badge}
        title="No badges received yet"
        description="When an account awards you a badge, it shows here for you to accept or reject. Badges you accept show on your profile."
      />
    );
  }
  return (
    <Card variant="panel" className="work-table-card recognition-badges-panel">
      <BadgeList
        badges={badges}
        empty="No badges received yet"
        state={(badge) => (badge.status === "unanswered" ? "Awaiting your response" : null)}
        actions={(badge) => (
          <BadgeResponseButtons
            repo={repo}
            awardUri={badge.uri}
            badgeUri={getDefinitionUri(badge)}
            kind={RESPONSE_KIND[badge.status]}
          />
        )}
      />
    </Card>
  );
}

type AwardedBadgeGroup = {
  definitionUri: AtUri;
  ownerDid: Did;
  rkey: string;
  title: string;
  type: string | null;
  description: string | null;
  iconUrl: string | null;
  awards: AwardedBadge[];
};

function groupAwardedBadges(created: BadgeDetail[], awards: AwardedBadge[]): AwardedBadgeGroup[] {
  const byUri = new Map<string, AwardedBadgeGroup>();
  for (const award of awards) {
    const definitionUri = getDefinitionUri(award);
    const existing = byUri.get(definitionUri);
    if (existing) {
      existing.awards.push(award);
    } else {
      byUri.set(definitionUri, {
        definitionUri,
        ownerDid: award.ownerDid,
        rkey: award.rkey,
        title: award.title,
        type: award.type,
        description: award.description,
        iconUrl: award.iconUrl,
        awards: [award],
      });
    }
  }
  // Newly created badges with no awards yet show at the top so the issuer can
  // award them right away after creating.
  const unawarded: AwardedBadgeGroup[] = [];
  for (const badge of created) {
    if (!byUri.has(badge.uri)) {
      unawarded.push({
        definitionUri: badge.uri,
        ownerDid: badge.ownerDid,
        rkey: badge.rkey,
        title: badge.title,
        type: badge.type,
        description: badge.description,
        iconUrl: badge.iconUrl,
        awards: [],
      });
    }
  }
  return [...unawarded, ...byUri.values()];
}

/**
 * The badges the account created or awarded, grouped by badge definition inside
 * the same framed panel as Received so the issuer can keep awarding the same
 * badge and open awaiting / accepted / rejected recipient reactions below it.
 */
export function AwardedBadges({
  repo,
  created,
  badges,
}: {
  repo: Did;
  created: BadgeDetail[];
  badges: AwardedBadge[];
}) {
  const groups = groupAwardedBadges(created, badges);
  if (groups.length === 0) {
    return (
      <Empty
        icon={Badge}
        title="No badges awarded yet"
        description="Create a badge and award it to an account or project. It shows here with recipients' responses."
      />
    );
  }
  return (
    <Card variant="panel" className="work-table-card recognition-badges-panel">
      <ul className="badge-list divided">
        {groups.map((group) => (
          <li key={group.definitionUri} className="badge-row-block">
            <div className="badge-row-main">
              <BadgeIcon badge={group} />
              <div className="badge-row-text">
                <p className="badge-row-head">
                  <IntentLink href={getBadgeHref(group)} className="badge-title" dir="auto">
                    {group.title}
                  </IntentLink>
                  {group.type && <span className="badge-type">{group.type}</span>}
                </p>
                <p className="badge-meta">
                  {group.awards.length === 0
                    ? "Not awarded yet"
                    : formatCount(group.awards.length, "award", "awards")}
                </p>
                {group.description && (
                  <p className="badge-note" dir="auto">
                    {group.description}
                  </p>
                )}
              </div>
              <div className="badge-row-actions">
                <AwardBadgeDialog
                  repo={repo}
                  definitionUri={group.definitionUri}
                  badgeTitle={group.title}
                />
              </div>
            </div>
            <BadgeAwardReactions awards={group.awards} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** "Create badge" (or compact "+ New" in phone top bar): links to badge creation for `repo`. */
export function NewBadge({ repo, compact = false }: { repo: Did; compact?: boolean }) {
  return (
    <Button
      {...SECTION_ACTION}
      href={`${getWorkspaceHref(repo)}/badges/new`}
      aria-label={compact ? "Create badge" : undefined}
    >
      <Plus size={16} aria-hidden />
      {compact ? "New" : "Create badge"}
    </Button>
  );
}
