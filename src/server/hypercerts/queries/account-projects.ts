// Public and workspace Projects share a portfolio. Load its pages together so
// the role and account filters, sorting and map all see the same projects.
import "server-only";

import { jsonToLex, l } from "@atproto/lex";
import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getActorName } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import { callView } from "@/server/external/views-service";
import { readPages } from "@/server/hypercerts/read-pages";
import { createFallbackHandler } from "@/server/telemetry/soft-fail";
import { tags } from "../cache";
import {
  getCollectionFromUri,
  getDidFromUri,
  getProjectTimeframe,
  type ProjectCard,
  TRUSTED_FUNDING_PLATFORMS,
  toPlace,
  toProjectCard,
} from "../views";
import { getPlaceFromRecord, mapBounded, withHandles } from "./client";

export type ProjectOwner = { did: Did; name: string; isGroup: boolean };
export type ProjectRole = "created" | "funded";
export type AccountProject = {
  project: ProjectCard;
  owner: ProjectOwner | null;
  timeframe: ReturnType<typeof getProjectTimeframe>;
  involvement: Record<ProjectRole, { personal: boolean; group: boolean }>;
};

const didField = l.string({ format: "did" });
const text = l.optional(l.string());
const date = l.optional(l.string({ format: "datetime" }));
const scope = l.object({ personal: l.boolean(), group: l.boolean() });
const web = l.typedRef(() => org.hypercerts.defs.uri);
const location = l.object({
  did: didField,
  name: l.string(),
  locationType: text,
  value: text,
  blobCid: l.optional(l.string({ format: "cid" })),
});
const project = l.object({
  uri: l.string({ format: "at-uri" }),
  did: didField,
  title: text,
  shortDescription: text,
  createdAt: date,
  startDate: date,
  endDate: date,
  avatar: l.optional(l.typedUnion([web, l.typedRef(() => org.hypercerts.defs.smallImage)], true)),
  banner: l.optional(l.typedUnion([web, l.typedRef(() => org.hypercerts.defs.largeImage)], true)),
  location: l.optional(location),
  displayName: text,
  isOrganization: l.optional(l.boolean()),
  created: scope,
  funded: scope,
});
const page = l.object({
  projects: l.array(project, { maxLength: 100 }),
  cursor: l.optional(l.string({ minLength: 1, maxLength: 4096 })),
});

async function toCard(row: l.InferOutput<typeof project>) {
  const card = toProjectCard({ uri: row.uri, did: row.did, record: { ...row, activityUris: [] } });
  if (!row.location) return card;
  const { did, name, locationType, value, blobCid } = row.location;
  const record: Parameters<typeof getPlaceFromRecord>[0] = {
    name,
    locationType,
    location: blobCid
      ? { $type: "org.hypercerts.defs#smallBlob", blob: { ref: blobCid } }
      : value
        ? { $type: "app.certified.location#string", string: value }
        : undefined,
  };
  const place = await getPlaceFromRecord(record, did, { reverseGeocode: false }).catch(
    createFallbackHandler(toPlace(record), "[account projects] location lookup failed", {
      uri: row.uri,
    }),
  );
  return place ? { ...card, location: place.short, point: place.point } : card;
}

async function fetchPortfolio(actors: Did[]) {
  const [did] = actors;
  const hasGroups = actors.length > 1;
  const trustedRecorders = TRUSTED_FUNDING_PLATFORMS;
  const { items, more } = await readPages(
    async (cursor) => {
      const raw = await callView("getPortfolio", { actors, trustedRecorders, limit: 100, cursor });
      if (raw === undefined) throw new Error("Missing Views portfolio");
      const result = page.parse(jsonToLex(raw));
      if (result.cursor && (result.cursor === cursor || !result.projects.length)) {
        throw new Error("Portfolio cursor did not advance");
      }
      return { items: result.projects, cursor: result.cursor };
    },
    { pages: 100, onLimit: "return-truncated" },
  );

  const groups = new Set(actors.slice(1));
  const projects = new Map<string, (typeof items)[number]>();
  for (const row of items) {
    if (
      !isAtUri(row.uri) ||
      getDidFromUri(row.uri) !== row.did ||
      getCollectionFromUri(row.uri) !== "org.hypercerts.collection" ||
      row.created.personal !== (row.did === did) ||
      row.created.group !== groups.has(row.did) ||
      (!hasGroups && row.funded.group) ||
      !(row.created.personal || row.created.group || row.funded.personal || row.funded.group)
    )
      throw new Error("Invalid project in Views portfolio");
    projects.set(row.uri, row);
  }
  const rows = [...projects.values()];
  // Only unnamed indexed owners need a verified handle as a display fallback.
  const [cards, unnamed] = await Promise.all([
    mapBounded(rows, 8, toCard),
    withHandles(
      rows
        .filter((row) => !row.displayName && row.isOrganization !== undefined)
        .map((row) => ({
          did: row.did,
          displayName: row.did,
          handle: null,
          isOrganization: !!row.isOrganization,
          description: null,
          avatarUrl: null,
        })),
    ),
  ]);
  const names = new Map(unnamed.map((actor) => [actor.did, getActorName(actor)]));
  const entries = rows.map(
    (row, i): AccountProject => ({
      project: cards[i],
      owner:
        row.created.personal && !hasGroups
          ? null
          : {
              did: row.did,
              name:
                row.displayName || names.get(row.did) || (row.created.personal ? "You" : row.did),
              isGroup: !row.created.personal && (row.created.group || (row.isOrganization ?? true)),
            },
      timeframe: getProjectTimeframe([
        {
          startDate: row.startDate ?? null,
          endDate: row.endDate ?? null,
          createdAt: null,
        },
      ]),
      involvement: { created: row.created, funded: row.funded },
    }),
  );
  return { entries, hasGroups, truncated: more };
}

const dependencies = [tags.projects, tags.activities, tags.funding, tags.actor];

async function getPublicPortfolio(actors: Did[]) {
  "use cache";
  cacheLife("public");
  for (const actor of actors) cacheTag(...dependencies.map((tag) => tag(actor)));
  return fetchPortfolio(actors);
}

export async function getAccountProjects(did: Did, groupDids: Did[]) {
  const actors = [...new Set([did, ...groupDids])];
  // A larger workspace cannot fit all invalidation tags in a single cache entry.
  return actors.length * dependencies.length > 128
    ? fetchPortfolio(actors)
    : getPublicPortfolio(actors);
}
