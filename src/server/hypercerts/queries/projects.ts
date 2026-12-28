// A project: its record, its place, whether the index has it, and the projects
// an activity is part of. An account's list of projects is in account-projects.ts.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { tags } from "../cache";
import {
  didOf,
  type Place,
  type ProjectCard,
  type ProjectDetail,
  plainLocation,
  toProjectCard,
  toProjectDetail,
} from "../views";
import { type AtUri, api, placeOf, read, readOrNull } from "./client";

async function fetchCollection(uri: string) {
  "use cache";
  cacheTag(tags.project(uri));

  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const view = body.collection;
  const hydrated = view.location?.record;
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking blobCid().
  return {
    detail: toProjectDetail(view),
    location: hydrated ? { did: hydrated.did, record: plainLocation(hydrated.record) } : null,
  };
}

/**
 * The project as the API has it: its author's card without a handle (the
 * handle needs outside lookups). A project's page shows this first.
 */
export async function getProjectRecord(uri: string): Promise<ProjectDetail | null> {
  return (await fetchCollection(uri))?.detail ?? null;
}

/** The API resolves the current location by URI even after an edit. */
export async function getProjectPlace(uri: string): Promise<Place | null> {
  "use cache";
  cacheTag(tags.project(uri));
  const collection = await fetchCollection(uri);
  if (!collection) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const location = collection.location;
  if (!location) return null;
  return placeOf(location.record, location.did, { geocodeName: true });
}

/** Whether the index shows project (collection) `uri` yet. Never cached: actions ask it after a write. */
export async function projectIndexed(uri: string): Promise<boolean> {
  return (await getIndexedProjectCid(uri)) !== null;
}

/** Uncached: the indexed CID of project (collection) `uri`, or null when absent. */
export async function getIndexedProjectCid(uri: string): Promise<string | null> {
  const body = await readOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  return body?.collection.cid ?? null;
}

/** The projects holding activity `uri`, any author's. */
export async function getProjectsWith(uri: string): Promise<ProjectCard[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.context(uri));
  cacheTag(tags.activities(didOf(uri)));

  const { collections } = await api.call(
    org.hypercerts.collection.listCollections,
    { itemUris: [uri as AtUri], types: ["project"], limit: 20 },
    read(),
  );
  return collections.map(toProjectCard);
}
