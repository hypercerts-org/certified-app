import type { Metadata } from "next";
import { nameOf } from "@/lib/format";
import type { ActivityCard, ActorDetail, BadgeDetail, ProjectDetail } from "@/lib/hypercerts/views";
import { actorSegment } from "@/lib/routes";

export const SITE_URL = "https://certified.app";
export const SITE_NAME = "Certified";

/**
 * Default social sharing image (1200×630) used when a page does not have a
 * dedicated hero/banner image of its own.
 */
export const DEFAULT_OG_IMAGE = {
  url: "/assets/certs-hero-1200x630.png",
  width: 1200,
  height: 630,
  alt: "Certified — One account. Your work. Recognized everywhere.",
} as const;

const MAX_DESCRIPTION = 200;

/** Normalizes whitespace and trims a description to a clean social preview length. */
export function trimMetaDescription(text: string | null | undefined, fallback: string): string {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  if (clean.length <= MAX_DESCRIPTION) return clean;
  const cut = clean.slice(0, MAX_DESCRIPTION - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export type OgImageInput =
  | { url: string; width?: number; height?: number; alt?: string }
  | string
  | null
  | undefined;

function normalizeImage(image: OgImageInput, fallbackAlt: string) {
  if (!image) return DEFAULT_OG_IMAGE;
  if (typeof image === "string") {
    return image.trim() ? { url: image.trim(), alt: fallbackAlt } : DEFAULT_OG_IMAGE;
  }
  return image.url.trim() ? { ...image, alt: image.alt ?? fallbackAlt } : DEFAULT_OG_IMAGE;
}

/**
 * Builds consistent Next.js Metadata with canonical URL, OpenGraph, and Twitter
 * card fields so link previews render cleanly on Facebook, LinkedIn, X, and
 * messaging apps.
 */
export function pageMetadata({
  title,
  absoluteTitle,
  description,
  path,
  image,
  card = "summary_large_image",
  type = "website",
  noIndex = false,
}: {
  title?: string;
  absoluteTitle?: string;
  description: string;
  /** Path starting with `/` for canonical and OpenGraph URL. */
  path?: string;
  /** Custom hero/banner/avatar image; falls back to `DEFAULT_OG_IMAGE`. */
  image?: OgImageInput;
  card?: "summary_large_image" | "summary";
  type?: "website" | "article" | "profile";
  noIndex?: boolean;
}): Metadata {
  const displayTitle = absoluteTitle ?? (title ? `${title} | ${SITE_NAME}` : SITE_NAME);
  const ogImage = normalizeImage(image, displayTitle);
  const canonicalPath = path ? (path.startsWith("/") ? path : `/${path}`) : undefined;

  return {
    title: absoluteTitle ? { absolute: absoluteTitle } : title,
    description,
    ...(canonicalPath ? { alternates: { canonical: canonicalPath } } : {}),
    ...(noIndex ? { robots: { index: false } } : {}),
    openGraph: {
      title: displayTitle,
      description,
      siteName: SITE_NAME,
      type,
      ...(canonicalPath ? { url: canonicalPath } : {}),
      images: [ogImage],
    },
    twitter: {
      card,
      title: displayTitle,
      description,
      images: [ogImage.url],
    },
  };
}

// Structured data (JSON-LD) for search engines and AI retrieval (SEO/AEO/GEO).

const absoluteUrl = (path: string) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

/**
 * Serializes JSON-LD safely for embedding inside `<script type="application/ld+json">`.
 * Escapes `<`, `>`, `&`, and line/paragraph separators so user-authored strings
 * can never break out of the script element.
 */
export function jsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/** Landing page structured data: Organization, WebSite, SoftwareApplication, and FAQPage. */
export function welcomeJsonLd(
  faqItems: readonly { question: string; answer: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: "Hypercerts Foundation",
        url: "https://hypercerts.org",
        logo: absoluteUrl("/apple-icon.png"),
        sameAs: [
          "https://github.com/hypercerts-org",
          "https://bsky.app/profile/hypercerts.org",
          "https://x.com/hypercerts",
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: SITE_URL,
        publisher: { "@id": `${SITE_URL}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${SITE_URL}/explore?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        applicationCategory: "SocialNetworkingApplication",
        operatingSystem: "Web",
        url: SITE_URL,
        description:
          "Personal and organization accounts for projects, funding history, badges, and endorsements — synced across connected apps.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "FAQPage",
        mainEntity: faqItems.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  };
}

/** Public profile structured data (`ProfilePage` wrapping `Person` or `Organization`). */
export function profileJsonLd(actor: ActorDetail): Record<string, unknown> {
  const slug = actor.handle ?? actor.did;
  const url = absoluteUrl(`/${actorSegment(slug)}`);
  const name = actor.profile.displayName || nameOf(actor);
  const description =
    (actor.profile.description || actor.longDescription || "").trim() || undefined;
  const sameAs = [
    ...(actor.website ? [actor.website] : []),
    ...actor.urls.map((entry) => entry.url),
  ];
  const image = actor.avatarFullUrl ?? actor.bannerUrl ?? undefined;

  const entity: Record<string, unknown> = {
    "@type": actor.isOrganization ? "Organization" : "Person",
    name,
    identifier: actor.did,
    url,
    ...(actor.handle ? { alternateName: `@${actor.handle}` } : {}),
    ...(description ? { description } : {}),
    ...(image ? { image } : {}),
    ...(sameAs.length > 0 ? { sameAs: [...new Set(sameAs)] } : {}),
    ...(actor.isOrganization && actor.legalName ? { legalName: actor.legalName } : {}),
    ...(actor.isOrganization && actor.publicEmail ? { email: actor.publicEmail } : {}),
    ...(actor.isOrganization && actor.foundedDateIso ? { foundingDate: actor.foundedDateIso } : {}),
  };

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    mainEntity: entity,
  };
}

function creatorEntity(author: {
  did: string;
  handle: string | null;
  displayName: string;
  isOrganization: boolean;
}) {
  const slug = author.handle ?? author.did;
  return {
    "@type": author.isOrganization ? "Organization" : "Person",
    name: nameOf(author),
    identifier: author.did,
    url: absoluteUrl(`/${actorSegment(slug)}`),
  };
}

/** Public project structured data (`CreativeWork` + `BreadcrumbList`). */
export function projectJsonLd(
  project: ProjectDetail,
  canonicalPath: string,
): Record<string, unknown> {
  const url = absoluteUrl(canonicalPath);
  const authorSlug = project.author.handle ?? project.author.did;
  const image = project.bannerUrl ?? project.imageUrl ?? undefined;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CreativeWork",
        name: project.title,
        url,
        identifier: project.uri,
        creator: creatorEntity(project.author),
        ...(project.summary ? { description: project.summary } : {}),
        ...(image ? { image } : {}),
        ...(project.createdAtIso ? { datePublished: project.createdAtIso } : {}),
      },
      breadcrumbs([
        { name: SITE_NAME, path: "/explore" },
        { name: nameOf(project.author), path: `/${actorSegment(authorSlug)}` },
        { name: project.title, path: canonicalPath },
      ]),
    ],
  };
}

/** Public activity structured data (`Article` + `BreadcrumbList`). */
export function activityJsonLd(
  activity: ActivityCard,
  canonicalPath: string,
): Record<string, unknown> {
  const url = absoluteUrl(canonicalPath);
  const authorSlug = activity.author.handle ?? activity.author.did;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: activity.title,
        url,
        identifier: activity.uri,
        author: creatorEntity(activity.author),
        publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
        ...(activity.summary ? { description: activity.summary } : {}),
        ...(activity.imageUrl ? { image: activity.imageUrl } : {}),
        ...(activity.createdAtIso ? { datePublished: activity.createdAtIso } : {}),
        ...(activity.scope ? { keywords: activity.scope } : {}),
      },
      breadcrumbs([
        { name: SITE_NAME, path: "/explore" },
        { name: nameOf(activity.author), path: `/${actorSegment(authorSlug)}` },
        { name: activity.title, path: canonicalPath },
      ]),
    ],
  };
}

/** Public badge definition structured data (`EducationalOccupationalCredential` + `BreadcrumbList`). */
export function badgeJsonLd(badge: BadgeDetail, canonicalPath: string): Record<string, unknown> {
  const url = absoluteUrl(canonicalPath);
  const issuerSlug = badge.issuer.handle ?? badge.issuer.did;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "EducationalOccupationalCredential",
        name: badge.title,
        url,
        identifier: badge.uri,
        recognizedBy: creatorEntity(badge.issuer),
        ...(badge.description ? { description: badge.description } : {}),
        ...(badge.type ? { credentialCategory: badge.type } : {}),
        ...(badge.iconUrl ? { image: badge.iconUrl } : {}),
      },
      breadcrumbs([
        { name: SITE_NAME, path: "/explore" },
        { name: nameOf(badge.issuer), path: `/${actorSegment(issuerSlug)}` },
        { name: badge.title, path: canonicalPath },
      ]),
    ],
  };
}
