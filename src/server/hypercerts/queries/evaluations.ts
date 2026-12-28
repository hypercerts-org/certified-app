// Author-scoped evaluation read queries for a profile's Evaluations tab and rail.
import { cacheLife, cacheTag } from "next/cache";
import "server-only";

import { org } from "@hypercerts-org/api";
import { nameOf } from "@/lib/format";
import { actorHref } from "@/lib/navigation/routes";
import { isDid } from "@/lib/records/validate";
import { tags } from "../cache";
import {
  collectionOf,
  didOf,
  type Evaluation,
  type FeedLink,
  type Page,
  toEvaluation,
} from "../views";
import { actorCards } from "./actors";
import {
  type AtUri,
  api,
  blobBases,
  type Did,
  fetchOrNull,
  needsBlobBase,
  requestOptions,
  withHandlesIn,
} from "./client";
import type { Count } from "./counts";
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

function actorDidOfSubject(uri: string): string | null {
  if (isDid(uri)) return uri;
  const collection = collectionOf(uri);
  if (collection && ACTOR_SUBJECT_COLLECTIONS.has(collection)) {
    const did = didOf(uri);
    return isDid(did) ? did : null;
  }
  return null;
}

/** Count of evaluations published by `did` (1 call, for the profile tab and rail). */
export async function getEvaluationCount(did: string): Promise<Count> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.evaluations(did));

  const page = await api.call(
    org.hypercerts.context.listEvaluations,
    { authors: [did as Did], includeTotal: true, limit: 1 },
    requestOptions(),
  );
  return { value: page.totalCount ?? page.evaluations.length, capped: false };
}

/** Evaluations with links to their files and their authors' verified handles. */
export async function withFilesAndHandles(
  views: org.hypercerts.context.getEvaluation.EvaluationView[],
): Promise<Evaluation[]> {
  const blobDids = views
    .filter((view) => needsBlobBase(view.record.content))
    .map((view) => view.did);

  const [bases, mappedWithoutBlobs] = await Promise.all([
    blobDids.length > 0 ? blobBases(blobDids) : Promise.resolve(new Map<string, string | null>()),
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
  did: string,
  cursor?: string,
): Promise<Page<ProfileEvaluation>> {
  "use cache";
  cacheLife("public");
  cacheTag(tags.evaluations(did));

  const page = await api.call(
    org.hypercerts.context.listEvaluations,
    {
      authors: [did as Did],
      sortDirection: "desc",
      limit: EVALUATIONS_PAGE,
      cursor,
    },
    requestOptions(),
  );

  const evaluations = await withFilesAndHandles(page.evaluations);

  const recordUris = new Set<string>();
  const actorDids = new Set<string>();
  for (const evaluation of evaluations) {
    const primary = evaluation.subjects[0];
    if (!primary) continue;
    const actorDid = actorDidOfSubject(primary);
    if (actorDid) {
      actorDids.add(actorDid);
    } else if (
      collectionOf(primary) === "org.hypercerts.collection" ||
      collectionOf(primary) === "org.hypercerts.claim.activity"
    ) {
      recordUris.add(primary);
    }
  }

  const [records, actors] = await Promise.all([
    getRecordTitles([...recordUris]),
    actorCards([...actorDids]),
  ]);

  const items: ProfileEvaluation[] = evaluations.map((evaluation) => {
    const primary = evaluation.subjects[0];
    let subject: FeedLink | null = null;
    if (primary) {
      const record = records.get(primary);
      if (record) {
        subject = { title: record.title, href: record.href };
      } else {
        const actorDid = actorDidOfSubject(primary);
        const actor = actorDid ? actors.get(actorDid) : undefined;
        if (actor) {
          subject = { title: nameOf(actor), href: actorHref(actor) };
        }
      }
    }
    return { ...evaluation, subject };
  });

  return { items, cursor: page.cursor ?? null };
}

/** Uncached: whether evaluation `uri` is indexed by the Hypercerts API. */
export async function evaluationIndexed(uri: string): Promise<boolean> {
  const body = await fetchOrNull(org.hypercerts.context.getEvaluation, {
    params: { uri: uri as AtUri },
  });
  return body !== null;
}
