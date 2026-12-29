// Cross-surface `unlisted` contract: one shared unlisted organization (with its
// own profile, project, activity, badge definition, and endorsement awards) must
// stay hidden across every public discovery surface while its public counterpart
// remains visible.

import { FIXED_NOW_MS, useFixedClock } from "@test/clock";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as searchGet } from "@/app/api/search/route";
import { getExploreAccounts, getExploreProjects } from "./explore";
import { getNetworkGraphData } from "./network-graph";
import { getSitemapRecords } from "./sitemap";
import {
  buildActivityView,
  buildActorView,
  buildBadgeAwardView,
  buildBadgeDefinitionView,
  buildCollectionView,
  buildProfileView,
  CID,
} from "./test-views";

const UNLISTED_ORG = "did:plc:unlistedorg1111111111111";
const PUBLIC_ORG = "did:plc:publicorg111111111111111";
const ISSUER = "did:plc:issuer111111111111111111";

const HANDLES: Record<string, string> = {
  [UNLISTED_ORG]: "secret.certified.one",
  [PUBLIC_ORG]: "public.certified.one",
  [ISSUER]: "issuer.certified.one",
};

const TRUSTED_URI = `at://${ISSUER}/org.hypercerts.collection/trusted`;

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/valkey", () => ({
  countInWindow: async () => 1,
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/external/identity", () => ({
  getHandle: async (did: string) => HANDLES[did] ?? null,
  resolveHandleFresh: async (did: string) => HANDLES[did] ?? null,
  getSitemapHandle: async (did: string) => HANDLES[did] ?? null,
}));
vi.mock("@/server/external/views-service", () => ({
  TRUSTED_EVALUATORS_URI: "at://did:plc:issuer111111111111111111/org.hypercerts.collection/trusted",
  readTrustedEvaluatorDidsFromPds: async () => [ISSUER],
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const CREATED_AT = new Date(FIXED_NOW_MS - 10 * DAY_MS).toISOString();

const UNLISTED_FIELDS = {
  profile: { displayName: "Canopy Secret", description: "Canopy work", createdAt: CREATED_AT },
  organization: { legalName: "Canopy Secret", visibility: "unlisted", createdAt: CREATED_AT },
};
const PUBLIC_FIELDS = {
  profile: { displayName: "Canopy Public", description: "Canopy work", createdAt: CREATED_AT },
  organization: { legalName: "Canopy Public", visibility: "public", createdAt: CREATED_AT },
};
const ISSUER_FIELDS = {
  profile: { displayName: "Canopy Reviewer", createdAt: CREATED_AT },
};

const ACTORS_BY_DID: Record<string, ReturnType<typeof buildActorView> & { handle: string }> = {
  [UNLISTED_ORG]: {
    ...buildActorView(UNLISTED_ORG, UNLISTED_FIELDS),
    handle: HANDLES[UNLISTED_ORG],
  },
  [PUBLIC_ORG]: { ...buildActorView(PUBLIC_ORG, PUBLIC_FIELDS), handle: HANDLES[PUBLIC_ORG] },
  [ISSUER]: { ...buildActorView(ISSUER, ISSUER_FIELDS), handle: HANDLES[ISSUER] },
};

const ALL_ACTORS = Object.values(ACTORS_BY_DID);

const PROJECTS = [
  buildCollectionView(
    `at://${UNLISTED_ORG}/org.hypercerts.collection/p-unlisted`,
    { title: "Canopy Secret Project", shortDescription: "Canopy", createdAt: CREATED_AT },
    UNLISTED_FIELDS,
  ),
  buildCollectionView(
    `at://${PUBLIC_ORG}/org.hypercerts.collection/p-public`,
    { title: "Canopy Public Project", shortDescription: "Canopy", createdAt: CREATED_AT },
    PUBLIC_FIELDS,
  ),
];

const ACTIVITIES = [
  buildActivityView(`at://${UNLISTED_ORG}/org.hypercerts.claim.activity/a-unlisted`, {
    createdAt: CREATED_AT,
  }),
  buildActivityView(`at://${PUBLIC_ORG}/org.hypercerts.claim.activity/a-public`, {
    createdAt: CREATED_AT,
  }),
];

const BADGE_DEFINITIONS = [
  buildBadgeDefinitionView(`at://${UNLISTED_ORG}/app.certified.badge.definition/b-unlisted`, {
    title: "Secret Endorsement",
    badgeType: "endorsement",
    createdAt: CREATED_AT,
  }),
  buildBadgeDefinitionView(`at://${PUBLIC_ORG}/app.certified.badge.definition/b-public`, {
    title: "Public Endorsement",
    badgeType: "endorsement",
    createdAt: CREATED_AT,
  }),
];

const ENDORSEMENT_AWARDS = [
  buildBadgeAwardView(`at://${ISSUER}/app.certified.badge.award/e-to-unlisted`, {
    subject: UNLISTED_ORG,
    badgeUri: `at://${ISSUER}/app.certified.badge.definition/endorse`,
    badge: { title: "Endorsement", badgeType: "endorsement" },
  }),
  buildBadgeAwardView(`at://${UNLISTED_ORG}/app.certified.badge.award/e-from-unlisted`, {
    subject: PUBLIC_ORG,
    badgeUri: `at://${UNLISTED_ORG}/app.certified.badge.definition/b-unlisted`,
    badge: { title: "Endorsement", badgeType: "endorsement" },
  }),
  buildBadgeAwardView(`at://${ISSUER}/app.certified.badge.award/e-to-public`, {
    subject: PUBLIC_ORG,
    badgeUri: `at://${ISSUER}/app.certified.badge.definition/endorse`,
    badge: { title: "Endorsement", badgeType: "endorsement" },
  }),
];

const BSKY_PROFILES = [
  { did: UNLISTED_ORG, handle: HANDLES[UNLISTED_ORG], displayName: "Canopy Secret" },
  { did: PUBLIC_ORG, handle: HANDLES[PUBLIC_ORG], displayName: "Canopy Public" },
  { did: ISSUER, handle: HANDLES[ISSUER], displayName: "Canopy Reviewer" },
];

const isUnlistedActor = (actor: (typeof ALL_ACTORS)[number]) =>
  (actor.organization?.record as { visibility?: unknown } | undefined)?.visibility === "unlisted";

/**
 * Serves the shared world fixture over fetch for both the Hypercerts API and
 * Bluesky AppView. Server-side `excludeUnlisted=true` is honored only when the
 * caller actually requests it, so dropping that parameter fails the contract.
 */
function stubSharedWorld() {
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = new URL(input);
    const path = url.pathname;

    // Bluesky public AppView endpoints
    if (path.endsWith("app.bsky.actor.searchActorsTypeahead")) {
      return Response.json({ actors: BSKY_PROFILES });
    }
    if (path.endsWith("app.bsky.actor.getProfiles")) {
      const wanted = new Set(url.searchParams.getAll("actors"));
      return Response.json({ profiles: BSKY_PROFILES.filter((p) => wanted.has(p.did)) });
    }
    if (path.endsWith("app.bsky.actor.getProfile")) {
      const id = url.searchParams.get("actor");
      const hit = BSKY_PROFILES.find((p) => p.did === id || p.handle === id);
      return hit ? Response.json(hit) : Response.json({ error: "NotFound" }, { status: 400 });
    }

    // Hypercerts API endpoints
    const method = path.split(".").at(-1) ?? "";

    if (method === "listCollections" || method === "searchCollections") {
      return Response.json({ collections: PROJECTS });
    }

    if (method === "getCollection") {
      if (url.searchParams.get("uri") === TRUSTED_URI) {
        return Response.json({
          collection: buildCollectionView(TRUSTED_URI, {
            items: [
              {
                itemIdentifier: {
                  uri: `at://${ISSUER}/app.certified.actor.profile/self`,
                  cid: CID,
                },
              },
            ],
          }),
        });
      }
      return Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 });
    }

    if (method === "searchActors") {
      const excludeUnlisted = url.searchParams.get("excludeUnlisted") === "true";
      const hasOrg = url.searchParams.get("hasOrganizationRecord");
      const actors = ALL_ACTORS.filter((actor) => {
        if (excludeUnlisted && isUnlistedActor(actor)) return false;
        if (hasOrg === "true" && !actor.organization) return false;
        if (hasOrg === "false" && actor.organization) return false;
        return true;
      });
      return Response.json({ actors });
    }

    if (method === "getActor") {
      const id = url.searchParams.get("actor") ?? "";
      const hit = ALL_ACTORS.find((a) => a.did === id || a.handle === id);
      return hit
        ? Response.json({ actor: hit })
        : Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 });
    }

    if (method === "getActors") {
      const wanted = new Set(url.searchParams.getAll("actors"));
      return Response.json({ actors: ALL_ACTORS.filter((a) => wanted.has(a.did)) });
    }

    if (method === "listOrganizations") {
      const visibility = url.searchParams.get("visibility");
      const excludeUnlisted = url.searchParams.get("excludeUnlisted") === "true";
      const orgs = ALL_ACTORS.filter((a) => a.organization);
      if (visibility === "unlisted") {
        return Response.json({ actors: orgs.filter(isUnlistedActor) });
      }
      return Response.json({
        actors: excludeUnlisted ? orgs.filter((a) => !isUnlistedActor(a)) : orgs,
      });
    }

    if (method === "listProfiles") {
      const excludeUnlisted = url.searchParams.get("excludeUnlisted") === "true";
      const hasOrg = url.searchParams.get("hasOrganizationRecord");
      const profiles = ALL_ACTORS.filter((a) => {
        if (excludeUnlisted && isUnlistedActor(a)) return false;
        if (hasOrg === "false" && a.organization) return false;
        return Boolean(a.profile);
      }).map((a) => buildProfileView(a.did, { createdAt: CREATED_AT }));
      return Response.json({ profiles });
    }

    if (method === "listActivities") {
      return Response.json({ activities: ACTIVITIES });
    }

    if (method === "listBadgeDefinitions") {
      return Response.json({ badgeDefinitions: BADGE_DEFINITIONS });
    }

    if (method === "listBadgeAwards") {
      const badgeTypes = url.searchParams.getAll("badgeTypes");
      if (badgeTypes.length > 0 && !badgeTypes.includes("endorsement")) {
        return Response.json({ badgeAwards: [] });
      }
      const authors = url.searchParams.getAll("authors");
      const filtered =
        authors.length > 0
          ? ENDORSEMENT_AWARDS.filter((a) => authors.includes(a.did))
          : ENDORSEMENT_AWARDS;
      return Response.json({ badgeAwards: filtered });
    }

    throw new Error(`Unexpected request in unlisted contract test: ${url}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useFixedClock();
  stubSharedWorld();
});

describe("cross-surface unlisted organization contract", () => {
  it("excludes the unlisted organization's projects from getExploreProjects (listing and search)", async () => {
    const listed = await getExploreProjects({ sort: "newest", limit: 10 });
    expect(listed.items.map((p) => p.author.did)).toEqual([PUBLIC_ORG]);

    const searched = await getExploreProjects({ query: "Canopy", sort: "newest", limit: 10 });
    expect(searched.items.map((p) => p.author.did)).toEqual([PUBLIC_ORG]);
  });

  it("excludes the unlisted organization from getExploreAccounts (listing, search, direct DID, and direct handle)", async () => {
    const all = await getExploreAccounts({ sort: "newest", type: "all", limit: 10 });
    expect(all.items.map((a) => a.did)).toContain(PUBLIC_ORG);
    expect(all.items.map((a) => a.did)).not.toContain(UNLISTED_ORG);

    const orgs = await getExploreAccounts({ sort: "newest", type: "organizations", limit: 10 });
    expect(orgs.items.map((a) => a.did)).toEqual([PUBLIC_ORG]);

    const byText = await getExploreAccounts({
      query: "Canopy",
      sort: "newest",
      type: "all",
      limit: 10,
    });
    expect(byText.items.map((a) => a.did)).toContain(PUBLIC_ORG);
    expect(byText.items.map((a) => a.did)).not.toContain(UNLISTED_ORG);

    // Direct DID and handle queries in Explore still exclude unlisted organizations.
    const byUnlistedDid = await getExploreAccounts({
      query: UNLISTED_ORG,
      sort: "newest",
      type: "all",
      limit: 10,
    });
    expect(byUnlistedDid.items).toEqual([]);

    const byUnlistedHandle = await getExploreAccounts({
      query: `@${HANDLES[UNLISTED_ORG]}`,
      sort: "newest",
      type: "all",
      limit: 10,
    });
    expect(byUnlistedHandle.items.map((a) => a.did)).not.toContain(UNLISTED_ORG);

    // Control: public organization IS returned for direct DID and handle queries.
    const byPublicDid = await getExploreAccounts({
      query: PUBLIC_ORG,
      sort: "newest",
      type: "all",
      limit: 10,
    });
    expect(byPublicDid.items.map((a) => a.did)).toEqual([PUBLIC_ORG]);

    const byPublicHandle = await getExploreAccounts({
      query: HANDLES[PUBLIC_ORG],
      sort: "newest",
      type: "all",
      limit: 10,
    });
    expect(byPublicHandle.items.map((a) => a.did)).toEqual([PUBLIC_ORG]);
  });

  it("excludes the unlisted organization from GET /api/search (sidebar and scope=actors name search)", async () => {
    const sidebarRes = await searchGet(
      new NextRequest("http://localhost:3000/api/search?q=Canopy"),
    );
    expect(sidebarRes.status).toBe(200);
    const sidebar = (await sidebarRes.json()) as {
      accounts: Array<{ id: string }>;
      projects: Array<{ id: string }>;
    };
    expect(sidebar.accounts.map((a) => a.id)).toContain(PUBLIC_ORG);
    expect(sidebar.accounts.map((a) => a.id)).not.toContain(UNLISTED_ORG);
    expect(sidebar.projects.map((p) => p.id)).toEqual([
      `at://${PUBLIC_ORG}/org.hypercerts.collection/p-public`,
    ]);

    // Sidebar direct DID query does not leak the unlisted org into accounts.
    const sidebarDidRes = await searchGet(
      new NextRequest(`http://localhost:3000/api/search?q=${encodeURIComponent(UNLISTED_ORG)}`),
    );
    const sidebarDid = (await sidebarDidRes.json()) as { accounts: Array<{ id: string }> };
    expect(sidebarDid.accounts.map((a) => a.id)).not.toContain(UNLISTED_ORG);

    // Actor picker name search filters out unlisted orgs even when Bluesky typeahead returns them.
    const actorsRes = await searchGet(
      new NextRequest("http://localhost:3000/api/search?scope=actors&q=Canopy"),
    );
    expect(actorsRes.status).toBe(200);
    const actorsBody = (await actorsRes.json()) as { actors: Array<{ did: string }> };
    expect(actorsBody.actors.map((a) => a.did)).toContain(PUBLIC_ORG);
    expect(actorsBody.actors.map((a) => a.did)).not.toContain(UNLISTED_ORG);
  });

  it("excludes the unlisted organization and all of its edges from getNetworkGraphData", async () => {
    const graph = await getNetworkGraphData();

    expect(graph.nodes.map((n) => n.did)).toContain(PUBLIC_ORG);
    expect(graph.nodes.map((n) => n.did)).not.toContain(UNLISTED_ORG);
    expect(graph.edges.map((e) => e.uri)).toEqual([
      `at://${ISSUER}/app.certified.badge.award/e-to-public`,
    ]);
    for (const edge of graph.edges) {
      expect(edge.issuerDid).not.toBe(UNLISTED_ORG);
      expect(edge.subjectDid).not.toBe(UNLISTED_ORG);
    }
  });

  it("excludes the unlisted organization and every record it published from getSitemapRecords", async () => {
    const records = await getSitemapRecords();
    const paths = records.map((r) => r.path);

    // Public organization and its records ARE included.
    expect(paths).toContain(`/${HANDLES[PUBLIC_ORG]}`);
    expect(paths).toContain(`/${HANDLES[PUBLIC_ORG]}/project/p-public`);
    expect(paths).toContain(`/${HANDLES[PUBLIC_ORG]}/activity/a-public`);
    expect(paths).toContain(`/${HANDLES[PUBLIC_ORG]}/badge/b-public`);

    // Unlisted organization and all of its records are excluded (by handle or DID).
    for (const path of paths) {
      expect(path).not.toContain(UNLISTED_ORG);
      expect(path).not.toContain(HANDLES[UNLISTED_ORG]);
      expect(path).not.toContain("p-unlisted");
      expect(path).not.toContain("a-unlisted");
      expect(path).not.toContain("b-unlisted");
    }
  });
});
