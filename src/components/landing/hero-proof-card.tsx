import { Check } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { IntentLink } from "@/components/intent-link";
import { APPS } from "@/lib/apps";
import { formatCount, nameOf } from "@/lib/format";
import { getFundingSummary, getProjectRecord, getRecordBadges } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { projectHref } from "@/lib/routes";

/** Pinned live project shown in the /welcome hero Living Proof card. */
const HERO_PROJECT_URI =
  "at://did:plc:fy7se5rntzrxaypm744nmcou/org.hypercerts.collection/3mmeoo5h2ws2q";

/**
 * WL1 Living Proof card for the /welcome hero: pulls the pinned featured
 * project, its cached funding totals, and its verified badge attestations so
 * visitors immediately see a real, portable AT Protocol record over the
 * guilloché seal.
 */
export default async function HeroProofCard() {
  const [project, funding, badges] = await Promise.all([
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
  ]);
  if (!project) return null;

  const stewardLine = [nameOf(project.author), project.location].filter(Boolean).join(" · ");
  const mainFunding = funding?.totals[0] ?? null;
  const supportersCount = funding ? funding.namedDonors || funding.gifts : 0;
  const uniqueIssuers = [...new Set(badges.map((badge) => nameOf(badge.issuer)))].slice(0, 2);
  const sealText =
    uniqueIssuers.length > 0
      ? `Attested by ${uniqueIssuers.join(" & ")}`
      : "Verified on AT Protocol";

  return (
    <aside className="lp-proof lp-hero__reveal" aria-label="Featured verified record">
      <div className="lp-proof__card-wrap">
        <IntentLink href={projectHref(project)} className="lp-proof__card">
          <span className="lp-proof__eyebrow">
            <span className="lp-proof__dot" aria-hidden />
            Verified record · AT Protocol
          </span>
          <h2 className="lp-proof__title" dir="auto">
            {project.title}
          </h2>
          {stewardLine && (
            <p className="lp-proof__sub" dir="auto">
              {stewardLine}
            </p>
          )}
          <dl className="lp-proof__stats">
            {mainFunding ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">{mainFunding.amount}</dd>
                <dt className="lp-proof__key">Verified gifts</dt>
              </div>
            ) : project.createdAt ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">{project.createdAt}</dd>
                <dt className="lp-proof__key">Published</dt>
              </div>
            ) : null}
            {supportersCount > 0 ? (
              <div className="lp-proof__stat">
                <dd className="lp-proof__value">
                  {formatCount(supportersCount)}
                  {funding?.capped ? "+" : ""}
                </dd>
                <dt className="lp-proof__key">{funding?.namedDonors ? "Supporters" : "Gifts"}</dt>
              </div>
            ) : null}
            <div className="lp-proof__stat">
              <dd className="lp-proof__value">
                {badges.length > 0
                  ? `${formatCount(badges.length)} ${badges.length === 1 ? "Badge" : "Badges"}`
                  : "AT Protocol"}
              </dd>
              <dt className="lp-proof__key">
                {uniqueIssuers.length > 0 ? uniqueIssuers.join(" · ") : "Portable record"}
              </dt>
            </div>
          </dl>
        </IntentLink>
        <div className="lp-proof__seal">
          <Check size={12} strokeWidth={2.5} aria-hidden />
          <span>{sealText}</span>
        </div>
      </div>

      <div className="lp-proof__strip">
        <span className="lp-proof__strip-label">Portable across</span>
        <ul className="lp-proof__apps">
          {APPS.map((app) => (
            <li key={app.name}>
              <a
                href={app.url}
                target="_blank"
                rel="noopener noreferrer"
                className="lp-proof__app-chip"
              >
                {app.name}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
