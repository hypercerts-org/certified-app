import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import type { AtUri } from "@/lib/records/identifiers";
import type {
  ActivityCard,
  ActorCard,
  ActorDetail,
  BadgeDetail,
  ProjectDetail,
} from "@/server/hypercerts/views";
import {
  buildActivityJsonLd,
  buildBadgeJsonLd,
  buildPageMetadata,
  buildProfileJsonLd,
  buildProjectJsonLd,
  buildReceiptJsonLd,
  buildWelcomeJsonLd,
  DEFAULT_OG_IMAGE,
  getMetadataBaseUrl,
  getParentOgImage,
  SITE_URL,
  shortenMetaDescription,
  toJsonLdScript,
} from "./metadata";

describe("getMetadataBaseUrl", () => {
  it("uses the Vercel preview branch host on preview deployments so OG previews resolve against the branch build", () => {
    expect(
      getMetadataBaseUrl({
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
        VERCEL_BRANCH_URL: "certified-app-git-v2-pr-8.vercel.app",
        VERCEL_URL: "certified-app-abc123.vercel.app",
      }).href,
    ).toBe("https://certified-app-git-v2-pr-8.vercel.app/");
  });

  it("falls back to VERCEL_URL on preview deployments when VERCEL_BRANCH_URL is absent", () => {
    expect(
      getMetadataBaseUrl({
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
        VERCEL_URL: "certified-app-abc123.vercel.app",
      }).href,
    ).toBe("https://certified-app-abc123.vercel.app/");
  });

  it("uses SITE_URL in production and when VERCEL_ENV is unset", () => {
    expect(
      getMetadataBaseUrl({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        VERCEL_URL: "certified-app-abc123.vercel.app",
      }).href,
    ).toBe(`${SITE_URL}/`);
    expect(getMetadataBaseUrl({ NODE_ENV: "test" }).href).toBe(`${SITE_URL}/`);
  });
});

describe("shortenMetaDescription", () => {
  it("falls back when text is blank or nullish", () => {
    expect(shortenMetaDescription("   \n  ", "Fallback")).toBe("Fallback");
    expect(shortenMetaDescription(null, "Fallback")).toBe("Fallback");
    expect(shortenMetaDescription(undefined, "Fallback")).toBe("Fallback");
  });

  it("collapses whitespace and truncates cleanly on a word boundary", () => {
    const long = `${"impact ".repeat(40)}end`;
    const result = shortenMetaDescription(long, "Fallback");
    expect(result.length).toBeLessThanOrEqual(200);
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toMatch(/\s…$/);
  });
});

describe("buildPageMetadata", () => {
  it("populates canonical, OpenGraph, and Twitter fields with the default OG image", () => {
    const meta = buildPageMetadata({
      title: "Terms of Service",
      description: "Terms for Certified.",
      path: "/terms",
    });

    expect(meta.title).toBe("Terms of Service");
    expect(meta.alternates).toEqual({ canonical: "/terms" });
    expect(meta.openGraph).toEqual({
      title: "Terms of Service | Certified",
      description: "Terms for Certified.",
      siteName: "Certified",
      locale: "en_US",
      type: "website",
      url: "/terms",
      images: [DEFAULT_OG_IMAGE],
    });
    expect(meta.twitter).toEqual({
      card: "summary_large_image",
      title: "Terms of Service | Certified",
      description: "Terms for Certified.",
      images: [DEFAULT_OG_IMAGE.url],
    });
    expect(DEFAULT_OG_IMAGE.url).toBe("/opengraph-image.png");
  });

  it("defers image tags to a colocated opengraph-image file when routeOgImage is true", () => {
    const meta = buildPageMetadata({
      title: "Graph",
      description: "Explore who vouches for whom.",
      path: "/graph",
      routeOgImage: true,
    });

    expect((meta.openGraph as Record<string, unknown> | undefined)?.images).toBeUndefined();
    expect((meta.twitter as Record<string, unknown> | undefined)?.images).toBeUndefined();
  });

  it("uses the explicit image and fills in a fallback alt title", () => {
    const meta = buildPageMetadata({
      title: "Alice",
      description: "Bio",
      image: { url: "https://certified.app/alice/opengraph-image-abc", width: 1200, height: 630 },
      type: "profile",
    });

    expect(meta.openGraph).toMatchObject({
      type: "profile",
      images: [
        {
          url: "https://certified.app/alice/opengraph-image-abc",
          width: 1200,
          height: 630,
          alt: "Alice | Certified",
        },
      ],
    });
    expect(meta.twitter).toMatchObject({
      images: ["https://certified.app/alice/opengraph-image-abc"],
    });
  });

  it("marks pages as noindex when requested", () => {
    const meta = buildPageMetadata({
      title: "Settings",
      description: "Account settings.",
      noIndex: true,
    });
    expect(meta.robots).toEqual({ index: false });
  });
});

describe("getParentOgImage", () => {
  it("passes on the image supplied by a parent segment's opengraph-image file", async () => {
    const parent = Promise.resolve({
      openGraph: {
        images: [
          {
            url: new URL("https://certified.app/x/opengraph-image-abc"),
            width: 1200,
            height: 630,
            alt: "X",
          },
        ],
      },
    }) as unknown as Parameters<typeof getParentOgImage>[0];

    const image = await getParentOgImage(parent);
    expect(image).toEqual({
      url: "https://certified.app/x/opengraph-image-abc",
      width: 1200,
      height: 630,
      alt: "X",
    });
    expect(buildPageMetadata({ description: "d", image }).openGraph?.images).toEqual([
      { url: "https://certified.app/x/opengraph-image-abc", width: 1200, height: 630, alt: "X" },
    ]);
  });

  it("returns null when the parent has no image so the page falls back to the default", async () => {
    const parent = Promise.resolve({ openGraph: null }) as unknown as Parameters<
      typeof getParentOgImage
    >[0];
    expect(await getParentOgImage(parent)).toBeNull();
    expect(buildPageMetadata({ description: "d", image: null }).openGraph?.images).toEqual([
      DEFAULT_OG_IMAGE,
    ]);
  });
});

describe("toJsonLdScript", () => {
  it("escapes HTML, script-breaking, and JS line separator characters in user-authored strings", () => {
    const out = toJsonLdScript({
      description: "</script><script>alert('xss')&</script>\u2028\u2029",
    });
    expect(out).not.toContain("</script>");
    expect(out).not.toContain("<");
    expect(out).not.toContain(">");
    expect(out).not.toContain("&");
    expect(out).not.toContain("\u2028");
    expect(out).not.toContain("\u2029");
    expect(out).toContain("\\u003c/script\\u003e");
    expect(out).toContain("\\u0026");
    expect(out).toContain("\\u2028\\u2029");
  });
});

describe("structured data builders", () => {
  // The Foundation as hypercerts.org describes it, under the same @id.
  const FOUNDATION = {
    "@type": "Organization",
    "@id": "https://hypercerts.org/#organization",
    name: "Hypercerts Foundation",
    url: "https://hypercerts.org",
  };

  it("builds buildWelcomeJsonLd with WebSite (published by the Foundation), SoftwareApplication, and FAQPage", () => {
    const data = buildWelcomeJsonLd([{ question: "What is Certified?", answer: "Open identity." }]);
    const graph = data["@graph"] as Record<string, unknown>[];
    expect(graph.map((n) => n["@type"])).toEqual(["WebSite", "SoftwareApplication", "FAQPage"]);
    expect(graph[0].publisher).toEqual(FOUNDATION);
    expect(graph[1].publisher).toEqual({ "@id": FOUNDATION["@id"] });
  });

  it("names each record's account as its author, marks the page part of Certified, and omits publisher", () => {
    const person: ActorCard = {
      description: null,
      avatarUrl: null,
      did: "did:plc:p1",
      handle: "ana.example",
      displayName: "Ana",
      isOrganization: false,
    };
    const org: ActorCard = {
      ...person,
      did: "did:plc:o1",
      handle: null,
      displayName: "Trees Org",
      isOrganization: true,
    };
    const projectUri: AtUri = "at://did:plc:p1/org.hypercerts.collection/r1";
    const activityUri: AtUri = "at://did:plc:o1/org.hypercerts.claim.activity/r2";
    const badgeUri: AtUri = "at://did:plc:o1/app.certified.badge.definition/r3";

    const project = buildProjectJsonLd(
      {
        uri: projectUri,
        title: "Trees",
        author: person,
      } as ProjectDetail,
      "/ana.example/project/r1",
    );
    const activity = buildActivityJsonLd(
      {
        uri: activityUri,
        title: "Planting",
        author: org,
      } as ActivityCard,
      "/did:plc:o1/activity/r2",
    );
    const badge = buildBadgeJsonLd(
      {
        uri: badgeUri,
        title: "Planter",
        type: "achievement",
        issuer: org,
      } as BadgeDetail,
      "/did:plc:o1/badge/r3",
    );
    const [projectNode, activityNode, badgeNode] = [project, activity, badge].map(
      (data) => (data["@graph"] as Record<string, unknown>[])[0],
    );

    expect(projectNode.author).toEqual({
      "@type": "Person",
      // At the DID, which never changes; the url is at the handle.
      "@id": `${SITE_URL}/did:plc:p1#account`,
      name: "Ana",
      identifier: "did:plc:p1",
      url: `${SITE_URL}/ana.example`,
    });
    expect(activityNode.author).toMatchObject({
      "@type": "Organization",
      "@id": `${SITE_URL}/did:plc:o1#account`,
    });
    expect(badgeNode).toMatchObject({ "@type": "CreativeWork", genre: "achievement" });
    expect(badgeNode.author).toEqual(activityNode.author);
    for (const node of [projectNode, activityNode, badgeNode]) {
      expect(node.publisher).toBeUndefined();
      expect(node.isPartOf).toEqual({
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "Certified",
        url: SITE_URL,
        publisher: FOUNDATION,
      });
    }
  });

  it("builds ProfilePage wrapping Organization vs Person with canonical URL and deduplicated sameAs", () => {
    const baseActor: ActorDetail = {
      did: "did:plc:org1",
      handle: "trees.example",
      displayName: "Trees Org",
      description: "Planting trees",
      avatarUrl: "https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:org1/cid@jpeg",
      avatarFullUrl: "https://cdn.bsky.app/img/avatar/plain/did:plc:org1/cid@jpeg",
      bannerUrl: null,
      isOrganization: true,
      profile: { displayName: "Trees Org", description: "Planting trees" },
      organizationTypes: ["nonprofit"],
      urls: [{ url: "https://trees.example", label: "Site" }],
      legalName: "Trees Foundation",
      publicEmail: "hi@trees.example",
      website: "https://trees.example",
      longDescription: null,
      foundedLabel: "Jan 2024",
      foundedDate: "2024-01-15",
      hasLocation: false,
      hasProfile: true,
      unlisted: false,
      pronouns: null,
      joinedLabel: null,
    };

    const org = buildProfileJsonLd(baseActor);
    expect(org["@type"]).toBe("ProfilePage");
    expect(org.isPartOf).toMatchObject({ "@id": `${SITE_URL}/#website` });
    expect(org.mainEntity).toMatchObject({
      "@type": "Organization",
      "@id": `${SITE_URL}/did:plc:org1#account`,
      name: "Trees Org",
      legalName: "Trees Foundation",
      alternateName: "@trees.example",
      identifier: "did:plc:org1",
      url: `${SITE_URL}/trees.example`,
      image: "https://cdn.bsky.app/img/avatar/plain/did:plc:org1/cid@jpeg",
      sameAs: ["https://trees.example"],
      email: "hi@trees.example",
      foundingDate: "2024-01-15",
    });

    const person = buildProfileJsonLd({
      ...baseActor,
      did: "did:plc:person1",
      handle: "ana.example",
      displayName: "Ana",
      profile: { displayName: "Ana", description: "Biologist" },
      isOrganization: false,
    });
    const personEntity = person.mainEntity as Record<string, unknown>;
    expect(personEntity["@type"]).toBe("Person");
    expect(personEntity.legalName).toBeUndefined();
    expect(personEntity.email).toBeUndefined();
    expect(personEntity.foundingDate).toBeUndefined();
  });

  it("builds CreativeWork and BreadcrumbList structured data for funding receipts", () => {
    const ld = buildReceiptJsonLd(
      {
        uri: "at://did:plc:maearth/org.hypercerts.funding.receipt/3rec1",
        title: "$500.00 donation to Trees Org",
        description: "$500.00 donation to Trees Org, recorded by Ma Earth on Certified.",
        recorder: {
          did: "did:plc:maearth",
          handle: "maearth.com",
          displayName: "Ma Earth",
          isOrganization: true,
        },
        date: "2026-11-19T08:50:13Z",
      },
      "/maearth.com/receipt/3rec1",
    );
    const graph = ld["@graph"] as Record<string, unknown>[];
    expect(graph[0]).toMatchObject({
      "@type": "CreativeWork",
      name: "$500.00 donation to Trees Org",
      identifier: "at://did:plc:maearth/org.hypercerts.funding.receipt/3rec1",
      url: `${SITE_URL}/maearth.com/receipt/3rec1`,
      datePublished: "2026-11-19T08:50:13Z",
      author: { "@type": "Organization", name: "Ma Earth", identifier: "did:plc:maearth" },
    });
    expect(graph[1]).toMatchObject({ "@type": "BreadcrumbList" });
  });
});

describe("robots.ts", () => {
  it("allows public pages and signed image URLs while disallowing other API and signed-in paths", () => {
    const config = robots();
    expect(config.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    const rules = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(rules.allow).toEqual(["/", "/api/image?"]);
    expect(rules.disallow).toEqual(
      expect.arrayContaining(["/api/", "/oauth/", "/workspace", "/settings", "/*/workspace"]),
    );
  });
});
