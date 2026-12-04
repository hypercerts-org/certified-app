import { unstable_rethrow } from "next/navigation";
import HeroProofDeck, { type HeroAccountEntry } from "@/components/landing/hero-proof-deck";
import { getAlsoOn } from "@/lib/also-on";
import { formatCount, nameOf } from "@/lib/format";
import {
  getActor,
  getEndorsements,
  getFundingSummary,
  getProjectRecord,
  getRecordBadges,
} from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref, projectHref } from "@/lib/routes";

/**
 * Curated live organization accounts with complete profiles, recorded funding,
 * received endorsements, and multi-app presence (distinct from Section 05's
 * Explore list).
 */
const HERO_ACCOUNTS = [
  {
    did: "did:plc:7zu5w6ofrl6ha5ooykapptwe",
    rkey: "3mn6qd4bp6c2q",
    shortLabel: "Tierra Valiente",
  },
  {
    did: "did:plc:5t5ulig2agi37nqgaoizw6ip",
    rkey: "3mlsnwj42i22u",
    shortLabel: "Grassroots Economics",
  },
  {
    did: "did:plc:22nx75vwrnnjxzwdcycz4rco",
    rkey: "3mn3m4k4x6k2q",
    shortLabel: "Dry Farming Institute",
  },
] as const;

/** Height-preserving placeholder while the live accounts stream in. */
export function HeroProofSkeleton() {
  return <div className="lp-proof lp-proof--skeleton" aria-hidden="true" />;
}

async function loadHeroAccount(
  item: (typeof HERO_ACCOUNTS)[number],
): Promise<HeroAccountEntry | null> {
  const uri = `at://${item.did}/org.hypercerts.collection/${item.rkey}`;
  const [actor, project, funding, badges, endorsements, alsoOn] = await Promise.all([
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
    getRecordBadges(uri).catch((err) => {
      unstable_rethrow(err);
      logError("[landing] hero record badges lookup failed", err, { uri });
      return [];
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
  const supportersCount = funding ? funding.namedDonors || funding.gifts : 0;
  const endorsers = [
    ...new Map(
      (endorsements?.latestReceived ?? []).map((entry) => [entry.issuer.did, entry.issuer]),
    ).values(),
  ]
    .slice(0, 3)
    .map((issuer) => ({
      did: issuer.did,
      name: nameOf(issuer),
      href: actorHref(issuer),
    }));

  const author = actor ?? project.author;
  const displayName = actor?.profile.displayName || nameOf(project.author);

  return {
    did: item.did,
    shortLabel: item.shortLabel,
    name: displayName,
    handle: actor?.handle ?? project.author.handle ?? null,
    avatarUrl: actor?.avatarUrl ?? project.author.avatarUrl ?? null,
    actorHref: actorHref(author),
    projectHref: projectHref(project),
    projectTitle: project.title,
    projectLocation: project.location ?? null,
    primaryStatValue: mainFunding ? mainFunding.amount : (project.createdAt ?? null),
    primaryStatLabel: mainFunding ? "Recorded funding" : project.createdAt ? "Published" : null,
    primaryStatDot: mainFunding ? "terracotta" : "pine",
    supportersValue:
      supportersCount > 0 ? `${formatCount(supportersCount)}${funding?.capped ? "+" : ""}` : null,
    supportersLabel:
      supportersCount > 0 ? (funding?.namedDonors ? "Supporters" : "Funding receipts") : null,
    badgesValue: badges.length > 0 ? formatCount(badges.length) : "Open",
    badgesLabel: badges.length > 0 ? (badges.length === 1 ? "Badge" : "Badges") : "Portable record",
    endorsers,
    alsoOn: alsoOn.map((link) => ({ app: link.app, href: link.href })),
  };
}

/**
 * Loads three live Certified organization accounts in parallel (all cached)
 * and renders them in the interactive HeroProofDeck switcher.
 */
export default async function HeroProofCard() {
  const loaded = await Promise.all(HERO_ACCOUNTS.map(loadHeroAccount));
  const entries = loaded.filter((entry): entry is HeroAccountEntry => entry !== null);
  if (entries.length === 0) return null;
  return <HeroProofDeck entries={entries} />;
}
