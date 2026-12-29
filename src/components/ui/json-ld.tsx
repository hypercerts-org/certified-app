// Writes structured data (JSON-LD) into a page, safely escaped.

import { toJsonLdScript } from "@/server/seo/metadata";

/** Renders a safely-escaped JSON-LD script block for search engines and AI crawlers. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: toJsonLdScript escapes <, >, &, and line separators
      dangerouslySetInnerHTML={{ __html: toJsonLdScript(data) }}
    />
  );
}
