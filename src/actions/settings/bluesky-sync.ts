"use server";

// Server Actions for Bluesky sync: comparing and syncing follows between
// Certified (`app.certified.graph.follow`) and Bluesky (`app.bsky.graph.follow`).

import { Client, currentDatetimeString, l, XrpcResponseError } from "@atproto/lex";
import { followAccount } from "@hypercerts-org/sdk/social";
import { updateTag } from "next/cache";
import { isDid } from "@/lib/records/validate";
import { getOAuthSession, SessionUnavailableError } from "@/server/auth/dal";
import { tags } from "@/server/hypercerts/cache";
import { actorCards } from "@/server/hypercerts/queries/actors";
import { readPages } from "@/server/hypercerts/read-pages";
import type { ActorCard } from "@/server/hypercerts/views";
import { parseInput, did as validDid } from "@/server/hypercerts/write/action-input";
import { type ReadRepository, readRepositoryFor } from "@/server/hypercerts/write/repo-reads";
import { sdkContext, writeFailure, writeTo } from "@/server/hypercerts/write/sdk";
import {
  authorizeWrite,
  isPreviewLiveWriteBlocked,
  PREVIEW_WRITE_BLOCKED,
} from "@/server/hypercerts/write/write-access";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { countInWindow, StoreUnavailableError } from "@/server/valkey";
import type { ActionFailure, SocialGraphComparison, SocialGraphSyncBatchResult } from "./types";

const MAX_FOLLOW_SCAN = 10_000;
const MAX_FOLLOW_PAGES = MAX_FOLLOW_SCAN / 100;
const FOLLOW_SCAN_TIMEOUT_MS = 30_000;
const FOLLOW_SCAN_LIMIT_PER_WINDOW = 30;
const FOLLOW_SCAN_WINDOW_SECONDS = 5 * 60;
const MAX_SYNC_BATCH = 25;
const SESSION_ENDED = "Your session has ended. Sign in again.";
/** A list of accounts to sync: entries that aren't DIDs are skipped, not refused. */
const SUBJECT_LIST = l.array(l.unknown());

function extractSubjectDid(value: Record<string, unknown>): string | null {
  const subject = value.subject;
  if (typeof subject === "string" && isDid(subject)) return subject;
  if (subject && typeof subject === "object") {
    const did = (subject as { did?: unknown }).did;
    if (typeof did === "string" && isDid(did)) return did;
  }
  return null;
}

async function allowSocialGraphScan(callerDid: string, repoDid: string): Promise<boolean> {
  try {
    return (
      (await countInWindow(`bsky-sync:${callerDid}:${repoDid}`, FOLLOW_SCAN_WINDOW_SECONDS)) <=
      FOLLOW_SCAN_LIMIT_PER_WINDOW
    );
  } catch (err) {
    if (!(err instanceof StoreUnavailableError)) {
      logError("[settings] bluesky sync rate limit check failed", err);
    }
    return true;
  }
}

async function readFollowSubjects(
  repo: ReadRepository,
  collection: l.NsidString,
  signal: AbortSignal,
): Promise<{ subjects: Set<string>; truncated: boolean }> {
  const subjects = new Set<string>();
  try {
    const { more: truncated } = await readPages(
      async (cursor) => {
        signal.throwIfAborted();
        const page = await repo.listRecords(collection, { limit: 100, cursor, signal });
        const pageDids = page.records.map((record) => extractSubjectDid(record.value));
        for (const did of pageDids) if (did) subjects.add(did);
        // Stop immediately on an empty page so a malicious PDS returning empty
        // pages with changing cursors cannot keep the loop running.
        return {
          items: pageDids,
          cursor: page.records.length > 0 ? page.cursor : undefined,
        };
      },
      { pages: MAX_FOLLOW_PAGES, items: MAX_FOLLOW_SCAN },
    );
    return { subjects, truncated };
  } catch (err) {
    // If the overall scan deadline fired after reading some pages, return what
    // we gathered so large accounts on slow PDSes still see a partial diff.
    if (signal.aborted && subjects.size > 0) {
      return { subjects, truncated: true };
    }
    throw err;
  }
}

/**
 * Compares `repoDid`'s Certified follows (`app.certified.graph.follow`) with
 * its Bluesky follows (`app.bsky.graph.follow`) directly from its PDS.
 */
export async function compareSocialGraph(
  repoDid: string,
): Promise<({ ok: true } & SocialGraphComparison) | ActionFailure> {
  const repoAccount = parseInput(validDid, repoDid);
  if (!repoAccount) return { ok: false, message: "Invalid account." };
  try {
    const access = await authorizeWrite(repoDid, "member");
    if (!access.ok) {
      const message =
        access.reason === "signed-out"
          ? SESSION_ENDED
          : "You don't have access to sync this account's follows.";
      return { ok: false, message };
    }
    const { session } = access;
    if (!(await allowSocialGraphScan(session.did, repoDid))) {
      return {
        ok: false,
        message: "Too many sync checks. Wait a few minutes and try again.",
      };
    }

    const repo = await readRepositoryFor(session, repoAccount);
    const signal = AbortSignal.timeout(FOLLOW_SCAN_TIMEOUT_MS);
    const [certified, bluesky] = await Promise.all([
      readFollowSubjects(repo, "app.certified.graph.follow", signal),
      readFollowSubjects(repo, "app.bsky.graph.follow", signal),
    ]);

    let inBothCount = 0;
    const onlyCertifiedDids: string[] = [];
    const onlyBlueskyDids: string[] = [];
    for (const did of certified.subjects) {
      if (bluesky.subjects.has(did)) inBothCount++;
      else onlyCertifiedDids.push(did);
    }
    for (const did of bluesky.subjects) {
      if (!certified.subjects.has(did)) onlyBlueskyDids.push(did);
    }

    // Resolve actor cards uncached: follow diffs are user-specific and can
    // exceed Next.js's 128-tag cache ceiling.
    const allCandidateDids = [...new Set([...onlyBlueskyDids, ...onlyCertifiedDids])];
    const cardsByDid =
      allCandidateDids.length > 0
        ? await actorCards(allCandidateDids)
        : new Map<string, ActorCard>();
    const toCard = (did: string): ActorCard =>
      cardsByDid.get(did) ?? {
        did,
        handle: null,
        displayName: did,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      };

    return {
      ok: true,
      certifiedCount: certified.subjects.size,
      blueskyCount: bluesky.subjects.size,
      inBothCount,
      onlyBluesky: onlyBlueskyDids.map(toCard),
      onlyCertified: onlyCertifiedDids.map(toCard),
      certifiedTruncated: certified.truncated,
      blueskyTruncated: bluesky.truncated,
    };
  } catch (err) {
    if (!(err instanceof SessionUnavailableError)) {
      logError("[settings] compareSocialGraph failed", err, { repoDid });
    }
    return { ok: false, message: "Couldn't compare your follow graphs right now." };
  }
}

/**
 * Imports selected Bluesky follows into `repoDid`'s Certified graph using
 * `@hypercerts-org/sdk/social` (`followAccount`). Pass `{ skipRevalidate: true }`
 * during 1-by-1 streaming loops and call `revalidateBlueskySync` once at the end.
 */
export async function importBlueskyFollows(
  repoDid: string,
  subjectDids: string[],
  options?: { skipRevalidate?: boolean },
): Promise<SocialGraphSyncBatchResult | ActionFailure> {
  if (!parseInput(validDid, repoDid) || !parseInput(SUBJECT_LIST, subjectDids)) {
    return { ok: false, message: "Invalid sync request." };
  }
  const uniqueDids = [...new Set(subjectDids)]
    .filter((did): did is string => typeof did === "string" && isDid(did) && did !== repoDid)
    .slice(0, MAX_SYNC_BATCH);
  if (uniqueDids.length === 0) {
    return { ok: true, imported: 0, failed: 0, unknown: 0, errors: [] };
  }

  try {
    const access = await authorizeWrite(repoDid, "member");
    if (!access.ok) {
      const message =
        access.reason === "signed-out"
          ? SESSION_ENDED
          : "You don't have permission to follow as this account.";
      return { ok: false, message };
    }
    const { session } = access;

    const context = await sdkContext(session);
    const repoOpt = writeTo(session, repoDid);
    const importedDids: string[] = [];
    let unknownCount = 0;
    const errors: { subjectDid: string; message: string; unknown?: boolean }[] = [];

    for (const subjectDid of uniqueDids) {
      try {
        await followAccount(context, { subject: { did: subjectDid } }, repoOpt);
        importedDids.push(subjectDid);
      } catch (err) {
        const reason = writeFailure(err, "importBlueskyFollow");
        const isUnknown = reason === "unknown";
        if (isUnknown) unknownCount++;
        errors.push({
          subjectDid,
          unknown: isUnknown,
          message: isUnknown
            ? "Couldn't confirm whether this follow was imported. Reload to check."
            : "Couldn't import this follow.",
        });
      }
    }

    if (importedDids.length > 0 && !options?.skipRevalidate) {
      updateTag(tags.follows(repoDid));
      updateTag(tags.feed(repoDid));
      for (const subjectDid of importedDids) {
        updateTag(tags.follows(subjectDid));
        updateTag(tags.feed(subjectDid));
      }
      await trackServerEvent("Bluesky sync", { props: { direction: "import" } });
    }
    return {
      ok: true,
      imported: importedDids.length,
      failed: errors.length - unknownCount,
      unknown: unknownCount,
      errors,
    };
  } catch (err) {
    if (!(err instanceof SessionUnavailableError)) {
      logError("[settings] importBlueskyFollows failed", err, { repoDid });
    }
    return { ok: false, message: "Couldn't import follows right now. Please try again." };
  }
}

/** Flushes follow and feed cache tags once after a multi-step Bluesky import finishes. */
export async function revalidateBlueskySync(
  repoDid: string,
  importedDids: string[],
): Promise<void> {
  if (!parseInput(validDid, repoDid) || !parseInput(SUBJECT_LIST, importedDids)) return;
  const access = await authorizeWrite(repoDid, "member");
  if (!access.ok) return;
  updateTag(tags.follows(repoDid));
  updateTag(tags.feed(repoDid));
  const capped = [...new Set(importedDids)]
    .filter((d) => typeof d === "string" && isDid(d))
    .slice(0, 100);
  for (const subjectDid of capped) {
    updateTag(tags.follows(subjectDid));
    updateTag(tags.feed(subjectDid));
  }
  if (capped.length > 0) {
    await trackServerEvent("Bluesky sync", { props: { direction: "import" } });
  }
}

/**
 * Exports selected Certified follows to the signed-in user's Bluesky graph
 * (`app.bsky.graph.follow`). Personal accounts only.
 */
export async function exportCertifiedFollowsToBluesky(
  subjectDids: string[],
): Promise<SocialGraphSyncBatchResult | ActionFailure> {
  if (isPreviewLiveWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_BLOCKED };
  if (!parseInput(SUBJECT_LIST, subjectDids)) {
    return { ok: false, message: "Invalid sync request." };
  }
  try {
    const session = await getOAuthSession();
    if (!session) return { ok: false, message: SESSION_ENDED };

    const uniqueDids = [...new Set(subjectDids)]
      .filter((did): did is string => typeof did === "string" && isDid(did) && did !== session.did)
      .slice(0, MAX_SYNC_BATCH);
    if (uniqueDids.length === 0) {
      return { ok: true, imported: 0, failed: 0, unknown: 0, errors: [] };
    }

    const client = new Client(session);
    let imported = 0;
    let unknownCount = 0;
    const errors: { subjectDid: string; message: string; unknown?: boolean }[] = [];

    for (const subjectDid of uniqueDids) {
      try {
        await client.createRecord({
          $type: "app.bsky.graph.follow" as l.NsidString,
          subject: subjectDid as l.DidString,
          createdAt: currentDatetimeString(),
        });
        imported++;
      } catch (err) {
        const isUnknown = !(err instanceof XrpcResponseError) || err.status >= 500;
        if (isUnknown) unknownCount++;
        logError("[settings] exportCertifiedFollow failed", err, { subjectDid });
        errors.push({
          subjectDid,
          unknown: isUnknown,
          message: isUnknown
            ? "Couldn't confirm whether this follow was added on Bluesky. Reload to check."
            : "Couldn't add this follow on Bluesky.",
        });
      }
    }

    if (imported > 0) {
      await trackServerEvent("Bluesky sync", { props: { direction: "export" } });
    }
    return {
      ok: true,
      imported,
      failed: errors.length - unknownCount,
      unknown: unknownCount,
      errors,
    };
  } catch (err) {
    if (!(err instanceof SessionUnavailableError)) {
      logError("[settings] exportCertifiedFollowsToBluesky failed", err);
    }
    return { ok: false, message: "Couldn't export follows right now. Please try again." };
  }
}
