// A project: its record, its place, whether the index has it, and the projects
// an activity is part of. An account's list of projects is in account-projects.ts.
import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { tags } from "../cache";
import {
  getDidFromUri,
  type Place,
  type ProjectDetail,
  toPlainLocation,
  toProjectDetail,
} from "../views";
import {
  type AtUri,
  api,
  type Did,
  fetchOrNull,
  getPlaceFromRecord,
  getRequestOptions,
} from "./client";

/** Project `uri` from the API, where a project is one type of collection. */
async function fetchProject(uri: string) {
  "use cache";
  cacheTag(tags.project(uri));

  const body = await fetchOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  if (!body) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const project = body.collection;
  const location = project.location?.record;
  // Map inside `"use cache"`: raw @atproto/lex views contain CID instances
  // whose prototypes are stripped on cache serialization, breaking getBlobCid().
  return {
    detail: toProjectDetail(project),
    location: location ? { did: location.did, record: toPlainLocation(location.record) } : null,
  };
}

/**
 * The project as the API has it: its author's card without a handle (the
 * handle needs outside lookups). A project's page shows this first.
 */
export async function getProjectRecord(uri: string): Promise<ProjectDetail | null> {
  return (await fetchProject(uri))?.detail ?? null;
}

/** The API resolves the current location by URI even after an edit. */
export async function getProjectPlace(uri: string): Promise<Place | null> {
  "use cache";
  cacheTag(tags.project(uri));
  const project = await fetchProject(uri);
  if (!project) {
    cacheLife("brief");
    return null;
  }
  cacheLife("public");
  const { location } = project;
  if (!location) return null;
  return getPlaceFromRecord(location.record, location.did, { geocodeName: true });
}

/** Whether the index shows project `uri` yet. Never cached: actions ask it after a write. */
export async function isProjectIndexed(uri: string): Promise<boolean> {
  return (await getIndexedProjectCid(uri)) !== null;
}

/** Uncached: the indexed CID of project `uri`, or null when absent. */
export async function getIndexedProjectCid(uri: string): Promise<string | null> {
  const body = await fetchOrNull(org.hypercerts.collection.getCollection, {
    params: { uri: uri as AtUri },
  });
  return body?.collection.cid ?? null;
}

/**
 * The projects holding activity `uri`, with their authors: its author's own
 * first, read apart so that other accounts' can't crowd them out.
 */
export async function getProjectsWith(uri: string): Promise<ProjectDetail[]> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.context(uri));
  cacheTag(tags.activities(getDidFromUri(uri)));

  const author = getDidFromUri(uri) as Did;
  const [own, all] = await Promise.all(
    [[author], undefined].map((authors) =>
      api.call(
        org.hypercerts.collection.listCollections,
        { authors, itemUris: [uri as AtUri], types: ["project"], limit: 20 },
        getRequestOptions(),
      ),
    ),
  );
  const others = all.collections.filter((collection) => collection.did !== author);
  return [...own.collections, ...others].map(toProjectDetail);
}
