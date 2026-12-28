// Landing page, section 05: featured organizations with live counts.

import { Avatar } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { ActorName, avatarOf } from "@/components/accounts/actor";
import LpArrow from "@/components/landing/lp-arrow";
import { IntentLink } from "@/components/ui/intent-link";
import { formatCount } from "@/lib/format";
import { actorHref } from "@/lib/navigation/routes";
import { getAcceptedBadgeCount, getActor, getRecordCounts } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

/** Three organizations from the founding community, as on staging. */
const FEATURED = [
  {
    did: "did:plc:pktwukejt6bnubpkhldnaeyc", // bees-and-trees-uga.certified.one
    name: "Bees and Trees Uganda",
    tagline: "Environmental education with smallholder farmers in the Mt. Elgon region of Uganda.",
  },
  {
    did: "did:plc:fy7se5rntzrxaypm744nmcou", // amazon-rainforest.certified.one
    name: "Amazon Rainforest Conservancy Northern Peru",
    tagline:
      "Protecting endangered tropical rainforest habitats and biodiversity in Northern Peru.",
  },
  {
    did: "did:plc:uuvfp7xadcud56pjxbka26lc", // rifai-sicilia.certified.one
    name: "Rifai Sicilia",
    tagline: "Regenerating Sicilian ecology through bioregional commons development.",
  },
] as const;

/** Height-preserving placeholder while featured profiles stream in. */
export function ExploreProfilesSkeleton() {
  return (
    <section className="lp-frame lp-block" aria-hidden="true">
      <div className="lp-panel lp-panel-pad">
        <div className="lp-explore__skeleton" />
      </div>
    </section>
  );
}

/**
 * Section 05: Featured organizations plate fetched from the cached API with
 * live project, activity, and badge counts.
 */
export default async function ExploreProfiles() {
  const profiles = await Promise.all(
    FEATURED.map(async (featured) => {
      const [actor, counts, badges] = await Promise.all([
        getActor(featured.did).catch((err) => {
          unstable_rethrow(err);
          logError("[landing] featured profile lookup failed", err, { did: featured.did });
          return null;
        }),
        getRecordCounts(featured.did).catch((err) => {
          unstable_rethrow(err);
          logError("[landing] featured record counts lookup failed", err, { did: featured.did });
          return null;
        }),
        getAcceptedBadgeCount(featured.did).catch((err) => {
          unstable_rethrow(err);
          logError("[landing] featured badge count lookup failed", err, { did: featured.did });
          return null;
        }),
      ]);
      return { featured, actor, counts, badges };
    }),
  );

  return (
    <section className="lp-frame lp-block" aria-labelledby="lp-explore-title">
      <div className="lp-panel lp-panel-pad">
        <div className="lp-split">
          <header className="lp-split__head">
            <p className="lp-label lp-index">
              <span className="lp-index__num">05</span>
              <span>Explore</span>
            </p>
            <h2 id="lp-explore-title" className="lp-title">
              See the work people are doing
            </h2>
            <p className="lp-split__lead">
              Browse people, organizations, and projects across the network. Our founding
              communities focus on ecological regeneration, and the network is open to any field,
              from open source and research to journalism and social enterprise.
            </p>
            <IntentLink href="/explore" className="lp-pill lp-pill--soft lp-pill--sm">
              Browse all profiles and projects <LpArrow />
            </IntentLink>
          </header>

          <div className="lp-explore__list">
            {profiles.map(({ featured, actor, counts, badges }) => {
              const account = {
                did: featured.did,
                handle: actor?.handle ?? null,
                displayName: actor?.profile.displayName || featured.name,
                avatarUrl: actor?.avatarUrl ?? null,
                isOrganization: actor?.isOrganization,
              };
              const liveBio = actor?.description?.trim() ?? "";
              const bio = liveBio.length >= 32 ? liveBio : featured.tagline;
              const metaItems = [
                counts && counts.projects.value > 0
                  ? {
                      accent: "pine" as const,
                      text: formatCount(counts.projects.value, "project", "projects"),
                    }
                  : null,
                counts && counts.activities.value > 0
                  ? {
                      accent: "ochre" as const,
                      text: formatCount(counts.activities.value, "activity", "activities"),
                    }
                  : null,
                badges && badges > 0
                  ? {
                      accent: "indigo" as const,
                      text: formatCount(badges, "badge", "badges"),
                    }
                  : null,
              ].filter((item): item is NonNullable<typeof item> => item !== null);

              return (
                <IntentLink
                  key={featured.did}
                  href={actor ? actorHref(actor) : actorHref(featured.did)}
                  className="lp-explore__row"
                >
                  <Avatar {...avatarOf(account)} size="lg" className="lp-explore__avatar" />
                  <span className="lp-explore__text">
                    <span className="lp-explore__title-line">
                      <ActorName actor={account} className="lp-explore__name" />
                      {account.handle ? (
                        <span className="lp-explore__handle">@{account.handle}</span>
                      ) : null}
                    </span>
                    <span className="lp-explore__bio">{bio}</span>
                    {metaItems.length > 0 && (
                      <span className="lp-explore__meta">
                        {metaItems.map((item) => (
                          <span key={item.text} className="lp-explore__meta-item">
                            <span className={`lp-dot lp-dot--${item.accent}`} aria-hidden />
                            {item.text}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <LpArrow className="lp-explore__arrow" />
                </IntentLink>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
