// A badge's own page, under the account that defined it
// (/{issuer}/badge/{rkey}): what the badge is, then who holds it, by the
// holder's response: Accepted, or Awaiting response. A holder is an account
// or a record (a project, an activity). Every badge on a profile links here, so a badge can be followed to everyone else who holds
// it.

import { Eyebrow, Skeleton, Text } from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthorLink } from "@/components/author-link";
import { BackLink } from "@/components/back-link";
import { BadgeHolderList } from "@/components/badge-holders";
import { BadgeIcon } from "@/components/badges";
import { PageTitle } from "@/components/page-title";
import { PeopleListSkeleton } from "@/components/people-list";
import { ProfileTabs, SegmentedLinksSkeleton } from "@/components/route-tabs";
import { formatCount } from "@/lib/format";
import {
  didOfSegment,
  getBadge,
  getBadgeHolderCount,
  listBadgeHolders,
} from "@/lib/hypercerts/queries";
import type { BadgeDetail } from "@/lib/hypercerts/views";
import { actorHref } from "@/lib/routes";
import { isRkey, safeDecode } from "@/lib/validate";

export type BadgeParams = Promise<{ actor: string; rkey: string }>;
type Which = "accepted" | "awaiting";

/** The badge at these params, or a 404. Shared with the pages' titles. */
export async function badgeFrom(params: BadgeParams) {
  const { actor: rawId, rkey } = await params;
  const id = safeDecode(rawId);
  if (!id || !isRkey(rkey)) notFound();
  // A handle or DID in the URL; the definition's URI needs the DID.
  const did = await didOfSegment(id);
  if (!did) notFound();
  const badge = await getBadge(`at://${did}/app.certified.badge.definition/${rkey}`);
  if (!badge) notFound();
  // The tabs link within the address the page was opened at (handle or DID).
  return { badge, base: `/${id}/badge/${rkey}` };
}

/**
 * The badge, from its definition (cached with the page), then its holders:
 * lists that render on each visit, so a badge not yet cached waits only for
 * the definition (see the profile layout).
 */
export async function BadgePage({ params, which }: { params: BadgeParams; which: Which }) {
  const { badge, base } = await badgeFrom(params);
  return (
    <>
      <BackLink fallbackHref={`${actorHref(badge.issuer)}/badges`} />
      <header className="badge-hero">
        <div className="badge-hero-art" aria-hidden="true">
          {/* biome-ignore lint/performance/noImgElement: static decorative SVG */}
          <img
            src="/assets/guilloche_01.svg"
            alt=""
            decoding="async"
            fetchPriority="low"
            className="guilloche-plate-img"
          />
        </div>
        <BadgeIcon badge={badge} large />
        <div className="stack">
          <Eyebrow>{badge.type ?? "Badge"}</Eyebrow>
          <PageTitle>
            <span dir="auto">{badge.title}</span>
          </PageTitle>
          <Text as="span" size="body-sm" tone="muted" className="byline">
            Issued by <AuthorLink author={badge.issuer} />
          </Text>
          {badge.description && (
            <Text relaxed className="prewrap" dir="auto">
              {badge.description}
            </Text>
          )}
        </div>
      </header>
      <Suspense fallback={<HoldersSkeleton which={which} />}>
        <Holders badge={badge} base={base} which={which} />
      </Suspense>
    </>
  );
}

/** Who holds the badge, by their response: Accepted, or Awaiting response. */
async function Holders({ badge, base, which }: { badge: BadgeDetail; base: string; which: Which }) {
  await connection(); // per visit: not in the cached page
  const activeResponse = which === "accepted" ? "accepted" : "unanswered";
  const otherResponse = which === "accepted" ? "unanswered" : "accepted";
  const [shown, otherTotal] = await Promise.all([
    listBadgeHolders(badge.uri, activeResponse, badge.allowedIssuers),
    getBadgeHolderCount(badge.uri, otherResponse, badge.allowedIssuers),
  ]);
  const acceptedTotal = which === "accepted" ? shown.total : otherTotal;
  const awaitingTotal = which === "accepted" ? otherTotal : shown.total;
  const count = (n: number) => (n > 0 ? formatCount(n) : undefined);
  return (
    <div className="profile-list-page">
      <ProfileTabs
        label="Holders"
        variant="segmented"
        tabs={[
          { label: "Accepted", href: base, count: count(acceptedTotal) },
          { label: "Awaiting response", href: `${base}/awaiting`, count: count(awaitingTotal) },
        ]}
      />
      <BadgeHolderList
        // A new list per tab: each keeps its own pages.
        key={which}
        badge={badge.uri}
        response={activeResponse}
        initial={{ items: shown.items, cursor: shown.cursor }}
        empty={which === "accepted" ? "No holders yet" : "No holders awaiting a response"}
      />
    </div>
  );
}

/** The holders on their way: the switch, then a list. */
function HoldersSkeleton({ which }: { which: Which }) {
  return (
    <div className="profile-list-page">
      <SegmentedLinksSkeleton
        labels={["Accepted", "Awaiting response"]}
        current={which === "accepted" ? "Accepted" : "Awaiting response"}
      />
      <PeopleListSkeleton />
    </div>
  );
}

/** The page on its way: the badge's header, the switch, then holders. */
export function BadgePageSkeleton({ which }: { which: Which }) {
  return (
    <>
      <div className="badge-hero" aria-hidden>
        <Skeleton variant="box" className="badge-icon badge-icon-large" />
        <div className="stack">
          <Skeleton variant="line" className="skeleton-meta" />
          <Skeleton variant="line" className="skeleton-name" />
          <Skeleton variant="text" lines={2} className="skeleton-lead" />
        </div>
      </div>
      <HoldersSkeleton which={which} />
    </>
  );
}
