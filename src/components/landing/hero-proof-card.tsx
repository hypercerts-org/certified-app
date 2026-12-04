import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { avatarOf } from "@/components/actor";
import { IntentLink } from "@/components/intent-link";
import { getAlsoOn } from "@/lib/also-on";
import { formatCount, nameOf } from "@/lib/format";
import {
  getEndorsements,
  getFundingSummary,
  getProjectRecord,
  getRecordBadges,
} from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref, projectHref } from "@/lib/routes";

/** Pinned live project shown in the /welcome hero Living Proof card (Brave Earth). */
const HERO_AUTHOR_DID = "did:plc:7zu5w6ofrl6ha5ooykapptwe";
const HERO_PROJECT_URI = `at://${HERO_AUTHOR_DID}/org.hypercerts.collection/3mn6qd4bp6c2q`;

/** Height-preserving placeholder while the live record streams in. */
export function HeroProofSkeleton() {
  return <div className="lp-proof lp-proof--skeleton" aria-hidden="true" />;
}

/**
 * Living Proof card floating on the hero's dusk teal gradient plate. It leads
 * with the account (Brave Earth), because an account is what Certified is
 * for; hypercerts.org's hero leads with a record. Below it: the account's
 * live project with its funding totals and badges, the endorsements the
 * account received (Silvi, BioFi Project, Biome Trust), and the apps the
 * project also appears on (Ma Earth, GainForest).
 */
export default async function HeroProofCard() {
  const [project, funding, badges, endorsements, alsoOn] = await Promise.all([
    getProjectRecord(HERO_PROJECT_URI).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero project lookup failed", err, { uri: HERO_PROJECT_URI });
      return null;
    }),
    getFundingSummary({ for: HERO_PROJECT_URI }).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero funding summary lookup failed", err, { uri: HERO_PROJECT_URI });
      return null;
    }),
    getRecordBadges(HERO_PROJECT_URI).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero record badges lookup failed", err, { uri: HERO_PROJECT_URI });
      return [];
    }),
    getEndorsements(HERO_AUTHOR_DID).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero endorsements lookup failed", err, { did: HERO_AUTHOR_DID });
      return null;
    }),
    getAlsoOn(HERO_PROJECT_URI).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero also-on lookup failed", err, { uri: HERO_PROJECT_URI });
      return [];
    }),
  ]);
  if (!project) return null;

  const accountLine = project.author.handle
    ? `@${project.author.handle}`
    : project.author.isOrganization
      ? "Organization account"
      : null;
  const mainFunding = funding?.totals[0] ?? null;
  const supportersCount = funding ? funding.namedDonors || funding.gifts : 0;
  const endorsers = [
    ...new Map(
      (endorsements?.latestReceived ?? []).map((item) => [item.issuer.did, item.issuer]),
    ).values(),
  ].slice(0, 3);

  return (
    <aside className="lp-proof lp-rise" aria-label="A live Certified account">
      <div className="lp-proof__shell">
        <IntentLink href={actorHref(project.author)} className="lp-proof__card">
          <div className="lp-proof__head">
            <span className="lp-proof__eyebrow">
              <span className="lp-dot lp-dot--pine" aria-hidden />
              Live account
            </span>
            <span className="lp-proof__head-right">
              <span className="lp-proof__dots" aria-hidden>
                <span className="lp-dot lp-dot--pine" />
                <span className="lp-dot lp-dot--terracotta" />
                <span className="lp-dot lp-dot--ochre" />
                <span className="lp-dot lp-dot--indigo" />
              </span>
              <span className="lp-proof__open" aria-hidden>
                <ArrowUpRight size={15} strokeWidth={1.65} />
              </span>
            </span>
          </div>
          <div className="lp-proof__identity">
            <Avatar {...avatarOf(project.author)} size="lg" />
            <div className="lp-proof__identity-text">
              <h2 className="lp-proof__title" dir="auto">
                {nameOf(project.author)}
              </h2>
              {accountLine && (
                <p className="lp-proof__handle" dir="ltr">
                  {accountLine}
                </p>
              )}
            </div>
          </div>
        </IntentLink>

        <IntentLink href={projectHref(project)} className="lp-proof__project">
          <span className="lp-proof__strip-label">Project</span>
          <p className="lp-proof__project-title" dir="auto">
            {project.title}
          </p>
          {project.location && (
            <p className="lp-proof__sub" dir="auto">
              {project.location}
            </p>
          )}
          <dl className="lp-proof__stats">
            {mainFunding ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">{mainFunding.amount}</dd>
                <dt className="lp-proof__key">
                  <span className="lp-dot lp-dot--terracotta" aria-hidden />
                  Recorded funding
                </dt>
              </div>
            ) : project.createdAt ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">{project.createdAt}</dd>
                <dt className="lp-proof__key">
                  <span className="lp-dot lp-dot--pine" aria-hidden />
                  Published
                </dt>
              </div>
            ) : null}
            {supportersCount > 0 ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">
                  {formatCount(supportersCount)}
                  {funding?.capped ? "+" : ""}
                </dd>
                <dt className="lp-proof__key">
                  <span className="lp-dot lp-dot--pine" aria-hidden />
                  {funding?.namedDonors ? "Supporters" : "Funding receipts"}
                </dt>
              </div>
            ) : null}
            <div className="lp-proof__stat">
              <dd className="lp-proof__value">
                {badges.length > 0 ? formatCount(badges.length) : "Open"}
              </dd>
              <dt className="lp-proof__key">
                <span className="lp-dot lp-dot--indigo" aria-hidden />
                {badges.length > 0 ? (badges.length === 1 ? "Badge" : "Badges") : "Portable record"}
              </dt>
            </div>
          </dl>
        </IntentLink>

        <div className="lp-proof__footer">
          {endorsers.length > 0 && (
            <div className="lp-proof__strip">
              <span className="lp-proof__strip-label">Endorsed by</span>
              {endorsers.map((endorser) => (
                <IntentLink
                  key={endorser.did}
                  href={actorHref(endorser)}
                  className="lp-proof__chip"
                >
                  <span className="lp-dot lp-dot--indigo" aria-hidden />
                  {nameOf(endorser)}
                </IntentLink>
              ))}
            </div>
          )}
          <div className="lp-proof__strip">
            {alsoOn.length > 0 ? (
              <>
                <span className="lp-proof__strip-label">Also on</span>
                {alsoOn.map((item) => (
                  <a
                    key={item.app}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lp-proof__chip"
                  >
                    {item.app}
                    <ArrowUpRight size={11} strokeWidth={1.65} aria-hidden />
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                ))}
              </>
            ) : (
              <IntentLink href="/apps" className="lp-proof__chip">
                Connected apps
                <ArrowUpRight size={11} strokeWidth={1.65} aria-hidden />
              </IntentLink>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
