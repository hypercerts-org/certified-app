// Author-scoped evaluation read queries for a profile's Evaluations tab and rail.

import "server-only";

import { org } from "@hypercerts-org/api";
import { cacheLife, cacheTag } from "next/cache";
import { getActorName } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";
import { tags } from "../cache";
import {
  type Evaluation,
  type FeedLink,
  getCollectionFromUri,
  getDidFromUri,
  type Page,
  toEvaluation,
} from "../views";
import { getActorCardsByDid } from "./actors";
import {
  api,
  fetchOrNull,
  getBlobBases,
  getRequestOptions,
  hasNonImageBlob,
  withHandlesIn,
} from "./client";
import { getRecordTitles } from "./record-titles";

/** An evaluation authored by an account, with its primary subject resolved to a link when known. */
export type ProfileEvaluation = Evaluation & {
  subject: FeedLink | null;
};

const EVALUATIONS_PAGE = 25;

const ACTOR_SUBJECT_COLLECTIONS = new Set([
  "app.certified.actor.organization",
  "app.certified.actor.profile",
  "app.bsky.actor.profile",
]);

function getSubjectActorDid(uri: AtUri): Did | null {
  if (isDid(uri)) return uri;
  const collection = getCollectionFromUri(uri);
  if (collection && ACTOR_SUBJECT_COLLECTIONS.has(collection)) {
    const did = getDidFromUri(uri);
    return isDid(did) ? did : null;
  }
  return null;
}

/** Evaluations with links to their files and their authors' verified handles. */
async function withFilesAndHandles(
  views: org.hypercerts.context.getEvaluation.EvaluationView[],
): Promise<Evaluation[]> {
  const blobDids = views
    .filter((view) => hasNonImageBlob(view.record.content))
    .map((view) => view.did);

  const [bases, mappedWithoutBlobs] = await Promise.all([
    blobDids.length > 0
      ? getBlobBases(blobDids)
      : Promise.resolve(new Map<string, string | null>()),
    withHandlesIn(
      views.map((view) => toEvaluation(view, null)),
      "author",
    ),
  ]);

  return bases.size === 0
    ? mappedWithoutBlobs
    : views.map((view, i) => ({
        ...toEvaluation(view, bases.get(view.did) ?? null),
        author: mappedWithoutBlobs[i].author,
      }));
}

/**
 * One page of evaluations published by `did`, newest first, with author handles,
 * file links, and subject titles/links resolved (projects, activities, profiles,
 * and organizations).
 */
export async function getActorEvaluations(
  did: Did,
  cursor?: string,
): Promise<Page<ProfileEvaluation>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.evaluations(did));

  const page = await api.call(
    org.hypercerts.context.listEvaluations,
    {
      authors: [did],
      sortDirection: "desc",
      limit: EVALUATIONS_PAGE,
      cursor,
    },
    getRequestOptions(),
  );

  const evaluations = await withFilesAndHandles(page.evaluations);

  const recordUris = new Set<AtUri>();
  const actorDids = new Set<Did>();
  for (const evaluation of evaluations) {
    const primary = evaluation.subjects[0];
    if (!primary) continue;
    const actorDid = getSubjectActorDid(primary);
    if (actorDid) {
      actorDids.add(actorDid);
    } else if (
      getCollectionFromUri(primary) === "org.hypercerts.collection" ||
      getCollectionFromUri(primary) === "org.hypercerts.claim.activity"
    ) {
      recordUris.add(primary);
    }
  }

  const [records, actors] = await Promise.all([
    getRecordTitles([...recordUris]),
    getActorCardsByDid([...actorDids]),
  ]);

  const items: ProfileEvaluation[] = evaluations.map((evaluation) => {
    const primary = evaluation.subjects[0];
    let subject: FeedLink | null = null;
    if (primary) {
      const record = records.get(primary);
      if (record) {
        subject = { title: record.title, href: record.href };
      } else {
        const actorDid = getSubjectActorDid(primary);
        const actor = actorDid ? actors.get(actorDid) : undefined;
        if (actor) {
          subject = { title: getActorName(actor), href: getActorHref(actor) };
        }
      }
    }
    return { ...evaluation, subject };
  });

  return { items, cursor: page.cursor ?? null };
}

/** Uncached: whether evaluation `uri` is indexed by the Hypercerts API. */
export async function isEvaluationIndexed(uri: AtUri): Promise<boolean> {
  const body = await fetchOrNull(org.hypercerts.context.getEvaluation, {
    params: { uri: uri },
  });
  return body !== null;
}
