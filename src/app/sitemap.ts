import type { MetadataRoute } from "next";
import { getSitemapRecords } from "@/lib/hypercerts/queries/sitemap";
import { SITE_URL } from "@/lib/seo";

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
    url: `${SITE_URL}/map`,
    changeFrequency: "daily",
    priority: 0.85,
  },
  {
    url: `${SITE_URL}/funding`,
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

/** Public indexable entry points, profiles, projects, activities, and badges for search crawlers. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const dynamic = await getSitemapRecords();
  return [
    ...STATIC_ENTRIES,
    ...dynamic.map((entry) => ({
      url: `${SITE_URL}${entry.path}`,
      ...(entry.lastModified ? { lastModified: new Date(entry.lastModified) } : {}),
      changeFrequency: entry.changeFrequency,
      priority: entry.priority,
    })),
  ];
}
