// /sitemap.xml: the public pages, for search engines.

import type { MetadataRoute } from "next";
import { unstable_rethrow } from "next/navigation";
import { getEmptySitemapRecords, getSitemapRecords } from "@/server/hypercerts/queries/sitemap";
import { SITE_URL } from "@/server/seo/metadata";
import { logError } from "@/server/telemetry/log";

const STATIC_ENTRIES: MetadataRoute.Sitemap = [
  {
    url: `${SITE_URL}/welcome`,
    lastModified: new Date("2026-11-29"),
    changeFrequency: "weekly",
    priority: 1,
  },
  {
    url: `${SITE_URL}/explore`,
    changeFrequency: "daily",
    priority: 0.9,
  },
  {
    url: `${SITE_URL}/explore/projects`,
    changeFrequency: "daily",
    priority: 0.85,
  },
  {
    url: `${SITE_URL}/explore/accounts`,
    changeFrequency: "daily",
    priority: 0.85,
  },
  {
    url: `${SITE_URL}/graph`,
    changeFrequency: "daily",
    priority: 0.85,
  },
  {
    url: `${SITE_URL}/help`,
    changeFrequency: "weekly",
    priority: 0.6,
  },
  {
    url: `${SITE_URL}/apps`,
    lastModified: new Date("2026-11-26"),
    changeFrequency: "weekly",
    priority: 0.8,
  },
  {
    url: `${SITE_URL}/terms`,
    lastModified: new Date("2026-05-06"),
    changeFrequency: "monthly",
    priority: 0.5,
  },
  {
    url: `${SITE_URL}/privacy`,
    lastModified: new Date("2026-11-10"),
    changeFrequency: "monthly",
    priority: 0.5,
  },
  {
    url: `${SITE_URL}/imprint`,
    lastModified: new Date("2026-05-11"),
    changeFrequency: "yearly",
    priority: 0.3,
  },
  {
    url: `${SITE_URL}/dsa`,
    lastModified: new Date("2026-05-06"),
    changeFrequency: "monthly",
    priority: 0.3,
  },
];

/**
 * The dynamic entries. When the API is down, or a remake couldn't read
 * everything in time, it throws, so crawlers keep getting the last sitemap;
 * the build, which has none, ships the static entries when the API is down
 * and makes the sitemap again within a minute.
 */
async function getDynamicEntries() {
  try {
    return await getSitemapRecords();
  } catch (err) {
    unstable_rethrow(err);
    if (process.env.NEXT_PHASE !== "phase-production-build") throw err;
    logError("[sitemap] dynamic entries failed", err);
    return getEmptySitemapRecords();
  }
}

/**
 * Public entry points, profiles, projects, activities and badges for search
 * crawlers. The dynamic entries have a URL and a date only: crawlers ignore
 * change frequency and priority, and some 22,000 entries have to stay well
 * under the 4.5 MB a Vercel function may answer.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const dynamic = await getDynamicEntries();
  return [
    ...STATIC_ENTRIES,
    ...dynamic.map((entry) => ({
      url: `${SITE_URL}${entry.path}`,
      ...(entry.lastModified ? { lastModified: entry.lastModified } : {}),
    })),
  ];
}
