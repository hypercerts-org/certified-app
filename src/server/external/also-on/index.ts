// Finds a project's or an account's pages on other apps that show the same
// records.

import "server-only";

import { cacheLife } from "next/cache";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { createSafeFetch } from "@/server/external/safe-fetch";
import { getIssuerBadgesForSubject } from "@/server/hypercerts/queries";
import { getDidFromUri, getRkeyFromUri, MAEARTH_DID } from "@/server/hypercerts/views";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";
import gainforestIcon from "./icons/gainforest.png";
import goodmarketIcon from "./icons/goodmarket.png";
import maearthIcon from "./icons/maearth.png";
import maearthPages from "./maearth-pages.json";

// "Also on": where an account or a project also has a page, on other apps
// that show the same open records (records belong to their authors, not to
// an app). Everything this feature knows is in this folder, behind one
// function, getAlsoOn, because part of it isn't read from the protocol:
//
// - Good Market writes the account's page on its "Good Market Approved"
//   badge (an award's url): read from the protocol.
// - GainForest builds its addresses from the records' own identifiers
//   (/projects/{did}/{rkey}, /account/{did}); its public sitemap says which
//   pages exist, read once a day.
// - Ma Earth's addresses are its own, looked up in maearth-pages.json, which
//   update-maearth-pages.mjs rebuilds from its sitemap. A stopgap until Ma
//   Earth writes its page on its badges, as Good Market does. A project in
//   Round 3 (Ma Earth's own badge on it) without a page of its own leads to
//   its organization's.
//
// The apps are a short, curated list while the ecosystem is small. A source
// that can't be read leaves its link out; the page still shows.

/** A page on another app, ready to show: the app's name, icon and what it is, and the address. */
export type AlsoOnLink = {
  app: string;
  /** The app's icon, served by Next from this folder. */
  icon: string;
  /** What the app is, in a few words: the link's tooltip. */
  about: string;
  href: string;
  /** A word after the app's name ("Approved"), or null. */
  note: string | null;
};

const APPS = {
  maearth: {
    app: "Ma Earth",
    icon: maearthIcon.src,
    about: "Collective funding for regenerative land projects",
    did: MAEARTH_DID,
  },
  gainforest: {
    app: "GainForest",
    icon: gainforestIcon.src,
    about: "Biodiversity monitoring and funding for nature stewards",
  },
  goodmarket: {
    app: "Good Market",
    icon: goodmarketIcon.src,
    about: "A digital commons for social enterprises",
    did: "did:plc:ipcx4wzsuz3c6nkqgas75rxw",
  },
} as const;

type AppId = keyof typeof APPS;

const toAlsoOnLink = (id: AppId, href: string, note: string | null = null): AlsoOnLink => {
  const { app, icon, about } = APPS[id];
  return { app, icon, about, href, note };
};

const maearth = maearthPages as {
  projects: Record<string, string>;
  accounts: Record<string, string>;
};

const GAINFOREST = "https://www.gainforest.app";

// GainForest's sitemap is another site's answer, so reading it has limits: no
// private address and no redirect (the safe fetch), how many files and how
// large each, and how large the list made from them, which is one cache entry
// that every page view reads. Sized from the sitemap in December 2026: 12
// files, the largest 4.75 MB, and a list of about 1,700 pages in 70 KB.
const MAX_SITEMAPS = 24;
const MAX_LIST_BYTES = 1024 * 1024;
const fetchSitemap = createSafeFetch({ responseMaxSize: 8 * 1024 * 1024, timeout: 15_000 });

type GainforestPages = { projects: string[]; accounts: string[] };

/**
 * The pages GainForest lists in its sitemap: projects as "did/rkey", accounts
 * as DIDs (from organization accounts and observation authors). A failed read
 * (logged) lists none, and is kept for minutes, so it isn't retried on every view.
 */
async function getGainforestPages(): Promise<GainforestPages> {
  "use cache: remote";
  try {
    const pages = await fetchGainforestPages();
    cacheLife("days");
    return pages;
  } catch (err) {
    cacheLife("minutes");
    return createFallbackHandler(
      { projects: [], accounts: [] },
      "[also-on] GainForest unavailable",
    )(err);
  }
}

async function fetchGainforestPages(): Promise<GainforestPages> {
  const fetchText = async (url: string) => {
    const response = await fetchSitemap(url, { redirect: "error" });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.text();
  };
  const index = await fetchText(`${GAINFOREST}/sitemap.xml`);
  const maps = [
    ...index.matchAll(/<loc>([^<]+\/(?:projects|organizations|observations)-\d+\.xml)<\/loc>/g),
  ]
    .map((m) => m[1])
    .filter((url) => url.startsWith(`${GAINFOREST}/`))
    .slice(0, MAX_SITEMAPS);
  const projects = new Set<string>();
  const accounts = new Set<string>();
  for (const xml of await Promise.all(maps.map(fetchText))) {
    for (const [, path] of xml.matchAll(
      /<loc>https:\/\/www\.gainforest\.app\/en\/([^<]+)<\/loc>/g,
    )) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(path);
      } catch {
        continue;
      }
      const [kind, ...rest] = decoded.split("/");
      if (kind === "projects" && rest.length === 2) projects.add(rest.join("/"));
      if (kind === "account" && rest.length === 1) accounts.add(rest[0]);
      if (kind === "observations" && rest.length === 2 && rest[0].startsWith("did:")) {
        accounts.add(rest[0]);
      }
    }
  }
  const pages = { projects: [...projects], accounts: [...accounts] };
  if (Buffer.byteLength(JSON.stringify(pages)) > MAX_LIST_BYTES) {
    throw new Error(`${GAINFOREST} lists more pages than fit in ${MAX_LIST_BYTES} bytes`);
  }
  return pages;
}

/** A source's link, or none when it has none or can't be read now (logged). */
async function readSource(name: string, read: () => Promise<AlsoOnLink | null>) {
  return read().catch(createFallbackHandler(null, `[also-on] ${name} unavailable`));
}

async function getProjectLinks(uri: AtUri): Promise<(AlsoOnLink | null)[]> {
  const did = getDidFromUri(uri);
  const rkey = getRkeyFromUri(uri);
  return Promise.all([
    readSource("Ma Earth", async () => {
      const own = maearth.projects[uri];
      if (own) return toAlsoOnLink("maearth", own);
      const organization = maearth.accounts[did];
      if (!organization) return null;
      const badges = await getIssuerBadgesForSubject(uri, APPS.maearth.did);
      const round3 = badges.some(
        (badge) => badge.issuer.did === APPS.maearth.did && badge.title === "Ma Earth Round 3",
      );
      return round3 ? toAlsoOnLink("maearth", organization) : null;
    }),
    readSource("GainForest", async () => {
      const { projects } = await getGainforestPages();
      return projects.includes(`${did}/${rkey}`)
        ? toAlsoOnLink("gainforest", `${GAINFOREST}/en/projects/${encodeURIComponent(did)}/${rkey}`)
        : null;
    }),
  ]);
}

async function getAccountPageLinks(did: Did): Promise<(AlsoOnLink | null)[]> {
  return Promise.all([
    readSource("Ma Earth", async () => {
      const page = maearth.accounts[did];
      return page ? toAlsoOnLink("maearth", page) : null;
    }),
    readSource("GainForest", async () => {
      const { accounts } = await getGainforestPages();
      return accounts.includes(did)
        ? toAlsoOnLink("gainforest", `${GAINFOREST}/en/account/${encodeURIComponent(did)}`)
        : null;
    }),
    readSource("Good Market", async () => {
      const badges = await getIssuerBadgesForSubject(did, APPS.goodmarket.did);
      const approved = badges.find(
        (badge) =>
          badge.issuer.did === APPS.goodmarket.did &&
          badge.title === "Good Market Approved" &&
          badge.url,
      );
      return approved?.url ? toAlsoOnLink("goodmarket", approved.url, "Approved") : null;
    }),
  ]);
}

// upstream: also-on
/**
 * The other apps' pages for `subject`: an account (its DID) or a project
 * (its org.hypercerts.collection URI). Empty for anything else.
 */
export async function getAlsoOn(subject: Did | AtUri): Promise<AlsoOnLink[]> {
  const links = isDid(subject)
    ? await getAccountPageLinks(subject)
    : subject.includes("/org.hypercerts.collection/")
      ? await getProjectLinks(subject)
      : [];
  return links.filter((link): link is AlsoOnLink => link !== null);
}
