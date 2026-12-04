import { Avatar } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { IntentLink } from "@/components/intent-link";
import { getAlsoOn } from "@/lib/also-on";
import { formatCount, nameOf } from "@/lib/format";
import {
  getActor,
  getEndorsements,
  getFundingSummary,
  getProjectRecord,
} from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref } from "@/lib/routes";

/**
 * Three live organization accounts with complete profiles, recorded funding,
 * received endorsements, and multi-app presence (distinct from Section 05's
 * Explore list).
 */
const HERO_ACCOUNTS = [
  {
    did: "did:plc:7zu5w6ofrl6ha5ooykapptwe",
    rkey: "3mn6qd4bp6c2q",
  },
  {
    did: "did:plc:5t5ulig2agi37nqgaoizw6ip",
    rkey: "3mlsnwj42i22u",
  },
  {
    did: "did:plc:22nx75vwrnnjxzwdcycz4rco",
    rkey: "3mn3m4k4x6k2q",
  },
] as const;

type HeroAccountRow = {
  did: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  href: string;
  projectTitle: string;
  fundingAmount: string | null;
  endorserCount: number;
  apps: readonly string[];
};

/** Height-preserving placeholder while the live accounts stream in. */
export function HeroProofSkeleton() {
  return <div className="lp-proof lp-proof--skeleton" aria-hidden="true" />;
}

async function loadHeroAccount(
  item: (typeof HERO_ACCOUNTS)[number],
): Promise<HeroAccountRow | null> {
  const uri = `at://${item.did}/org.hypercerts.collection/${item.rkey}`;
  const [actor, project, funding, endorsements, alsoOn] = await Promise.all([
    getActor(item.did).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero actor lookup failed", err, { did: item.did });
      return null;
    }),
    getProjectRecord(uri).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero project lookup failed", err, { uri });
      return null;
    }),
    getFundingSummary({ for: uri }).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero funding summary lookup failed", err, { uri });
      return null;
    }),
    getEndorsements(item.did).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero endorsements lookup failed", err, { did: item.did });
      return null;
    }),
    getAlsoOn(uri).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero also-on lookup failed", err, { uri });
      return [];
    }),
  ]);
  if (!project) return null;

  const mainFunding = funding?.totals[0] ?? null;
  const author = actor ?? project.author;
  const displayName = actor?.profile.displayName || nameOf(project.author);

  return {
    did: item.did,
    name: displayName,
    handle: actor?.handle ?? project.author.handle ?? null,
    avatarUrl: actor?.avatarUrl ?? project.author.avatarUrl ?? null,
    href: actorHref(author),
    projectTitle: project.title,
    fundingAmount: mainFunding ? mainFunding.amount : null,
    endorserCount: endorsements?.receivedCount ?? 0,
    apps: alsoOn.map((link) => link.app),
  };
}

/**
 * Stacked 3-account directory preview inside one frosted window on the
 * /welcome hero plate: equal visual weight for three live organizations,
 * showing avatar, name, handle, top project, recorded funding, endorsements,
 * and connected apps.
 */
export default async function HeroProofCard() {
  const loaded = await Promise.all(HERO_ACCOUNTS.map(loadHeroAccount));
  const rows = loaded.filter((row): row is HeroAccountRow => row !== null);
  if (rows.length === 0) return null;

  return (
    <aside className="lp-proof lp-rise" aria-label="Live Certified organization accounts">
      <div className="lp-proof__shell">
        <div className="lp-proof__bar">
          <span className="lp-proof__eyebrow">
            <span className="lp-dot lp-dot--pine" aria-hidden />
            Live accounts
          </span>
          <IntentLink href="/explore/accounts" className="lp-proof__all">
            <span className="lp-proof__dots" aria-hidden>
              <span className="lp-dot lp-dot--pine" />
              <span className="lp-dot lp-dot--terracotta" />
              <span className="lp-dot lp-dot--ochre" />
              <span className="lp-dot lp-dot--indigo" />
            </span>
            <span>All accounts</span>
            <ArrowUpRight size={13} strokeWidth={1.65} aria-hidden />
          </IntentLink>
        </div>

        <ul className="lp-proof__rows">
          {rows.map((row) => (
            <li key={row.did} className="lp-proof__row-item">
              <IntentLink href={row.href} className="lp-proof__row">
                <Avatar
                  src={row.avatarUrl ?? undefined}
                  name={row.name}
                  shape="square"
                  size="md"
                  className="lp-proof__row-avatar"
                />
                <div className="lp-proof__row-body">
                  <div className="lp-proof__row-head">
                    <span className="lp-proof__row-name" dir="auto">
                      {row.name}
                    </span>
                    <span className="lp-proof__open" aria-hidden>
                      <ArrowUpRight size={14} strokeWidth={1.65} />
                    </span>
                  </div>
                  {row.handle && (
                    <span className="lp-proof__row-handle" dir="ltr">
                      @{row.handle}
                    </span>
                  )}
                  <p className="lp-proof__row-project" dir="auto">
                    {row.projectTitle}
                  </p>
                  <div className="lp-proof__row-meta">
                    {row.fundingAmount && (
                      <span className="lp-proof__metric">
                        <span className="lp-dot lp-dot--terracotta" aria-hidden />
                        <strong>{row.fundingAmount}</strong>
                      </span>
                    )}
                    {row.endorserCount > 0 && (
                      <span className="lp-proof__metric">
                        <span className="lp-dot lp-dot--indigo" aria-hidden />
                        {formatCount(row.endorserCount)}{" "}
                        {row.endorserCount === 1 ? "endorsement" : "endorsements"}
                      </span>
                    )}
                    {row.apps.length > 0 && (
                      <span className="lp-proof__row-apps">
                        {row.apps.map((app) => (
                          <span key={app} className="lp-proof__app-tag">
                            {app}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              </IntentLink>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
