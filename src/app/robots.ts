// /robots.txt: which pages crawlers may visit.

import type { MetadataRoute } from "next";
import { SITE_URL } from "@/server/seo/metadata";

// Public pages (profiles, projects, activities, badges, explore, apps, legal)
// are open to search engines and AI crawlers. Signed-in and per-viewer routes
// are disallowed to preserve crawl budget (and also carry noindex metadata).
// Served at /robots.txt (otherwise it would be read as a handle by [actor]).
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/image?"],
      disallow: [
        "/api/",
        "/oauth/",
        "/sign-in",
        "/workspace",
        "/feed",
        "/settings",
        "/*/workspace",
        "/*/settings",
        "/*/edit",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
