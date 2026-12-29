// Page metadata and structured data (JSON-LD) for search engines and link
// previews.

import "server-only";

import type { Metadata, ResolvingMetadata } from "next";
import { getActorName } from "@/lib/format";
import { getActorSegment } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import type {
  ActivityCard,
  ActorCard,
  ActorDetail,
  BadgeDetail,
  ProjectDetail,
} from "@/server/hypercerts/views";

export const SITE_URL = "https://certified.app";
export const SITE_NAME = "Certified";

/**
 * Base URL for Next.js `metadataBase`. On Vercel preview deployments, resolves
 * to the preview host so OG image links resolve against the preview build
 * instead of production. In production (and local/test defaults), uses `SITE_URL`.
 */
export function getMetadataBaseUrl(env: NodeJS.ProcessEnv = process.env): URL {
  if (env.VERCEL_ENV === "preview") {
    const previewHost = env.VERCEL_BRANCH_URL || env.VERCEL_URL;
    if (previewHost) return new URL(`https://${previewHost}`);
  }
  return new URL(SITE_URL);
}

/** Default social sharing image (1200×630): the static `src/app/opengraph-image.png`. */
export const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Certified | One account. Your data.",
} as const;

const MAX_DESCRIPTION = 200;

/** Normalizes whitespace and trims a description to a clean social preview length. */
export function shortenMetaDescription(text: string | null | undefined, fallback: string): string {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  if (clean.length <= MAX_DESCRIPTION) return clean;
  const cut = clean.slice(0, MAX_DESCRIPTION - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export type OgImageInput =
  { url: string; width?: number; height?: number; alt?: string } | string | null | undefined;

function normalizeImage(image: OgImageInput, fallbackAlt: string) {
  if (!image) return null;
  return typeof image === "string"
    ? { url: image, alt: fallbackAlt }
    : { ...image, alt: image.alt ?? fallbackAlt };
}

/**
 * The share image a parent segment's `opengraph-image` file supplies, for a
 * child page: a page that sets `openGraph` replaces its parent's, image
 * included, so it passes this on as its `image` (the Next.js-documented way).
 */
export async function getParentOgImage(parent: ResolvingMetadata): Promise<OgImageInput> {
  const image = (await parent).openGraph?.images?.[0];
  if (!image) return null;
  if (typeof image === "string") return image;
  return {
    url: String(image.url),
    width: Number(image.width) || undefined,
    height: Number(image.height) || undefined,
    alt: image.alt,
  };
}

/**
 * Builds consistent Next.js Metadata with canonical URL, OpenGraph, and Twitter
 * card fields so link previews render cleanly on Facebook, LinkedIn, X, and
 * messaging apps. Pass `routeOgImage: true` only on a page whose own segment
 * has an `opengraph-image` file, so Next.js injects that image; a child page
 * passes `image: await getParentOgImage(parent)`. All others get
 * `DEFAULT_OG_IMAGE` (`/opengraph-image.png`).
 */
export function buildPageMetadata({
  title,
  absoluteTitle,
  description,
  path,
  image,
  routeOgImage = false,
  type = "website",
  noIndex = false,
}: {
  title?: string;
  absoluteTitle?: string;
  description: string;
  /** Path starting with `/` for canonical and OpenGraph URL. */
  path?: string;
  /** The share image, when it isn't this route's own (a parent's: `getParentOgImage`). */
  image?: OgImageInput;
  /** True on routes with a colocated `opengraph-image` file so Next.js supplies `og:image` and `twitter:image`. */
  routeOgImage?: boolean;
  type?: "website" | "article" | "profile";
  noIndex?: boolean;
}): Metadata {
  const displayTitle = absoluteTitle ?? (title ? `${title} | ${SITE_NAME}` : SITE_NAME);
  const customImage = normalizeImage(image, displayTitle);
  const ogImage = customImage ?? (routeOgImage ? null : DEFAULT_OG_IMAGE);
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
      locale: "en_US",
      type,
      ...(canonicalPath ? { url: canonicalPath } : {}),
      ...(ogImage ? { images: [ogImage] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: displayTitle,
      description,
      ...(ogImage ? { images: [ogImage.url] } : {}),
    },
  };
}

// Structured data (JSON-LD) for search engines and AI retrieval (SEO/AEO/GEO).

const toAbsoluteUrl = (path: string) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
const toAbsoluteImageUrl = (url: string | null | undefined) =>
  url?.startsWith("/") ? toAbsoluteUrl(url) : url || undefined;

/**
 * Serializes JSON-LD safely for embedding inside `<script type="application/ld+json">`.
 * Escapes `<`, `>`, `&`, and line/paragraph separators so user-authored strings
 * can never break out of the script element.
 */
export function toJsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildBreadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: toAbsoluteUrl(item.path),
    })),
  };
}

/**
 * The Hypercerts Foundation, which runs Certified. Its full description lives
 * on hypercerts.org under the same `@id`; here it is named only as the
 * publisher of the site and the app, never of the records people publish.
 */
const FOUNDATION = {
  "@type": "Organization",
  "@id": "https://hypercerts.org/#organization",
  name: "Hypercerts Foundation",
  url: "https://hypercerts.org",
};

/** Certified, the website every public page is part of. */
const WEBSITE = {
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: SITE_NAME,
  url: SITE_URL,
  publisher: FOUNDATION,
};

/** Landing page structured data: WebSite (published by the Foundation), SoftwareApplication, and FAQPage. */
export function buildWelcomeJsonLd(
  faqItems: readonly { question: string; answer: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        ...WEBSITE,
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
          "Personal and organization accounts for projects, funding history, badges, and endorsements, synced across connected apps.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": FOUNDATION["@id"] },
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
export function buildProfileJsonLd(actor: ActorDetail): Record<string, unknown> {
  const slug = actor.handle ?? actor.did;
  const url = toAbsoluteUrl(`/${getActorSegment(slug)}`);
  const name = actor.profile.displayName || getActorName(actor);
  const description =
    (actor.profile.description || actor.longDescription || "").trim() || undefined;
  const sameAs = [
    ...(actor.website ? [actor.website] : []),
    ...actor.urls.map((entry) => entry.url),
  ];
  const image = toAbsoluteImageUrl(actor.avatarFullUrl ?? actor.bannerUrl);

  const entity: Record<string, unknown> = {
    "@type": actor.isOrganization ? "Organization" : "Person",
    "@id": getAccountEntityId(actor.did),
    name,
    identifier: actor.did,
    url,
    ...(actor.handle ? { alternateName: `@${actor.handle}` } : {}),
    ...(description ? { description } : {}),
    ...(image ? { image } : {}),
    ...(sameAs.length > 0 ? { sameAs: [...new Set(sameAs)] } : {}),
    ...(actor.isOrganization && actor.legalName ? { legalName: actor.legalName } : {}),
    ...(actor.isOrganization && actor.publicEmail ? { email: actor.publicEmail } : {}),
    ...(actor.isOrganization && actor.foundedDate ? { foundingDate: actor.foundedDate } : {}),
  };

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    isPartOf: WEBSITE,
    mainEntity: entity,
  };
}

/**
 * An account's `@id`, the same on every page that names it: its profile's
 * address at its DID and `#account`. A handle can change; the DID doesn't.
 * Its `url` is the profile's canonical address, at the handle.
 */
const getAccountEntityId = (did: Did) => `${toAbsoluteUrl(`/${getActorSegment(did)}`)}#account`;

/** The account that published a record, as the record's author. */
function buildAccountEntity(
  account: Pick<ActorCard, "did" | "handle" | "displayName" | "isOrganization">,
) {
  const url = toAbsoluteUrl(`/${getActorSegment(account.handle ?? account.did)}`);
  return {
    "@type": account.isOrganization ? "Organization" : "Person",
    "@id": getAccountEntityId(account.did),
    name: getActorName(account),
    identifier: account.did,
    url,
  };
}

/** A record's breadcrumbs: Explore, then its author's (or issuer's) profile, then the record. */
function buildRecordBreadcrumbs(
  owner: { did: Did; handle: string | null; displayName: string },
  title: string,
  canonicalPath: string,
) {
  return buildBreadcrumbs([
    { name: SITE_NAME, path: "/explore" },
    { name: getActorName(owner), path: `/${getActorSegment(owner.handle ?? owner.did)}` },
    { name: title, path: canonicalPath },
  ]);
}

function buildRecordGraph(
  node: Record<string, unknown>,
  owner: Parameters<typeof buildAccountEntity>[0],
  title: string,
  canonicalPath: string,
): Record<string, unknown> {
  const url = toAbsoluteUrl(canonicalPath);
  return {
    "@context": "https://schema.org",
    "@graph": [
      { ...node, url, author: buildAccountEntity(owner), isPartOf: WEBSITE },
      buildRecordBreadcrumbs(owner, title, canonicalPath),
    ],
  };
}

/** Public project structured data (`CreativeWork` + `BreadcrumbList`). */
export function buildProjectJsonLd(project: ProjectDetail, canonicalPath: string) {
  return buildRecordGraph(
    {
      "@type": "CreativeWork",
      name: project.title,
      identifier: project.uri,
      ...(project.summary ? { description: project.summary } : {}),
      image: toAbsoluteImageUrl(project.bannerUrl ?? project.coverUrl),
      ...(project.createdAt ? { datePublished: project.createdAt } : {}),
    },
    project.author,
    project.title,
    canonicalPath,
  );
}

/** Public activity structured data (`Article` + `BreadcrumbList`). */
export function buildActivityJsonLd(activity: ActivityCard, canonicalPath: string) {
  return buildRecordGraph(
    {
      "@type": "Article",
      headline: activity.title,
      identifier: activity.uri,
      ...(activity.summary ? { description: activity.summary } : {}),
      ...(activity.imageUrl ? { image: toAbsoluteImageUrl(activity.imageUrl) } : {}),
      ...(activity.createdAt ? { datePublished: activity.createdAt } : {}),
      ...(activity.scope ? { keywords: activity.scope } : {}),
    },
    activity.author,
    activity.title,
    canonicalPath,
  );
}

/**
 * Public badge definition structured data (`CreativeWork` + `BreadcrumbList`).
 * A badge is a design its issuer awards; a credential is what someone holds.
 */
export function buildBadgeJsonLd(badge: BadgeDetail, canonicalPath: string) {
  return buildRecordGraph(
    {
      "@type": "CreativeWork",
      name: badge.title,
      identifier: badge.uri,
      ...(badge.description ? { description: badge.description } : {}),
      ...(badge.type ? { genre: badge.type } : {}),
      ...(badge.iconUrl ? { image: toAbsoluteImageUrl(badge.iconUrl) } : {}),
    },
    badge.issuer,
    badge.title,
    canonicalPath,
  );
}

/** Public funding receipt structured data (`CreativeWork` + `BreadcrumbList`). */
export function buildReceiptJsonLd(
  r: {
    uri: AtUri;
    title: string;
    description: string;
    recorder: Parameters<typeof buildAccountEntity>[0];
    date: string | null;
  },
  canonicalPath: string,
) {
  return buildRecordGraph(
    {
      "@type": "CreativeWork",
      name: r.title,
      description: r.description,
      identifier: r.uri,
      ...(r.date ? { datePublished: r.date } : {}),
    },
    r.recorder,
    r.title,
    canonicalPath,
  );
}
