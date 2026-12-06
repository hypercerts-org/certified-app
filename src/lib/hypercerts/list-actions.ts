"use server";

// Workspace → Lists actions: creating lists with @hypercerts-org/sdk/collection,
// and editing list details, adding/removing items, and deleting lists via
// writes.ts (compare-and-swap on CID) until the SDK supports collection edits
// and deletes.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { awardBadge } from "@hypercerts-org/sdk/badge";
import { createCollection } from "@hypercerts-org/sdk/collection";
import { updateTag } from "next/cache";
import { getOAuthSession } from "@/lib/auth/dal";
import { isMember } from "@/lib/cgs";
import { tags } from "@/lib/hypercerts/cache";
import { waitForIndex } from "@/lib/hypercerts/index-wait";
import {
  badgeAwardIndexed,
  getActorCards,
  getIndexedEndorsement,
  getIndexedList,
  getIndexedListsByType,
} from "@/lib/hypercerts/queries";
import {
  clearPendingEndorsementGiven,
  clearPendingList,
  clearPendingListItems,
  recordPendingEndorsementRevoked,
  recordPendingList,
  recordPendingListDelete,
  recordPendingListItemsAdded,
  recordPendingListItemsRemoved,
} from "@/lib/hypercerts/pending-writes";
import { parseTarget } from "@/lib/hypercerts/resolve-target";
import { sdkContext, type WriteFailure, writeFailure, writeTo } from "@/lib/hypercerts/sdk";
import {
  didOf,
  ENDORSEMENT_BADGE_TYPE,
  formatDate,
  type ListItem,
  PLAIN_ENDORSEMENT,
  rkeyOf,
} from "@/lib/hypercerts/views";
import {
  addItemsToList,
  deleteBadgeAward,
  deleteCollectionRecord,
  findEndorsementDefinition,
  removeItemsFromList,
  repositoryFor,
  resolveAccountProfileRef,
  resolvePublicRecord,
  updateListDetails,
  WriteError,
} from "@/lib/hypercerts/writes";
import { getDid } from "@/lib/identity";
import { fitsList, type ListKind } from "@/lib/lists";
import { logError } from "@/lib/log";
import { workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

const MAX_DESCRIPTION_LENGTH = 10_000;

const COLLECTION_TYPES: Record<ListKind["label"], string> = {
  Activities: "list:certs",
  Projects: "list:projects",
  Accounts: "list:accounts",
  Endorsements: "list:endorsements",
  Badges: "list:badges",
};

type ListFailure = WriteFailure | "signed-out" | "conflict";
export type ListActionFailed = { ok: false; reason: ListFailure; message: string };

export type CreateListResult = { ok: true; href: string; indexed: boolean } | ListActionFailed;
export type EditListResult = { ok: true; indexed: boolean } | ListActionFailed;
export type AddListItemsResult =
  | {
      ok: true;
      added: number;
      skipped: number;
      /** Lines naming nothing that could be found. */
      unresolved: string[];
      /** Lines naming a record this list doesn't hold (a project in an activities list). */
      wrongKind: string[];
      indexed: boolean;
    }
  | ListActionFailed;
export type RemoveListItemsResult =
  | { ok: true; removed: number; indexed: boolean }
  | ListActionFailed;
type RemoveAndDeleteEndorsementsResult =
  | { ok: true; removed: number; deleted: number; indexed: boolean }
  | ListActionFailed;
export type DeleteListResult = { ok: true; href: string; indexed: boolean } | ListActionFailed;

export type ListMembershipRow = {
  uri: string;
  rkey: string;
  title: string;
  itemCount: number;
  included: boolean;
};

export type ListsForItemResult = { ok: true; lists: ListMembershipRow[] } | ListActionFailed;
export type ToggleListItemResult =
  | { ok: true; included: boolean; indexed: boolean }
  | ListActionFailed;
export type CreateListWithItemResult =
  | { ok: true; list: ListMembershipRow; indexed: boolean }
  | (ListActionFailed & { createdList?: ListMembershipRow });

function listUri(repo: string, rkey: string) {
  return `at://${repo}/org.hypercerts.collection/${rkey}`;
}

function mapError(err: unknown, what: string): { reason: ListFailure; message?: string } {
  if (err instanceof WriteError) {
    return {
      reason: err.reason,
      message: err.reason === "invalid" ? err.message : undefined,
    };
  }
  return { reason: writeFailure(err, what) };
}

function messageFor(reason: ListFailure, action: string): string {
  switch (reason) {
    case "signed-out":
      return `Your session has ended. Sign in again to ${action}.`;
    case "forbidden":
      return `You don't have permission to ${action} for this account.`;
    case "conflict":
      return "This list was changed somewhere else. Reload and try again.";
    case "invalid":
      return `Couldn't ${action} with what was entered.`;
    case "unknown":
      return "We couldn't confirm whether the change succeeded. Reload to check.";
    case "unavailable":
      return `Couldn't ${action} right now. Please try again.`;
  }
}

function fail(reason: ListFailure, action: string, message?: string): ListActionFailed {
  return { ok: false, reason, message: message ?? messageFor(reason, action) };
}

function validateListMeta(
  input: { title?: unknown; description?: unknown } | undefined,
  action: string,
): { ok: true; title: string; description: string } | ListActionFailed {
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  if (!title) return fail("invalid", action, "Add a name for the list.");
  if (title.length > 256) {
    return fail("invalid", action, "Name must be 256 characters or fewer.");
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return fail("invalid", action, "Description is too long.");
  }
  return { ok: true, title, description };
}

async function withListAccess<T>(
  repo: string,
  action: string,
  logWhat: string,
  work: (session: OAuthSession, repoDid: l.DidString) => Promise<T | ListActionFailed>,
): Promise<T | ListActionFailed> {
  if (typeof repo !== "string" || !isDid(repo)) return fail("invalid", action);
  try {
    const session = await getOAuthSession();
    if (!session) return fail("signed-out", action);
    if (!(await isMember(session, repo))) return fail("forbidden", action);
    return await work(session, repo as l.DidString);
  } catch (err) {
    const mapped = mapError(err, logWhat);
    return fail(mapped.reason, action, mapped.message);
  }
}

async function waitAndExpireList(uri: string, cid: string, repo: string, expireActor = false) {
  const indexed = await waitForIndex(async () => (await getIndexedList(uri))?.cid === cid);
  if (indexed) {
    updateTag(tags.list(uri));
    updateTag(tags.projects(repo));
    if (expireActor) updateTag(tags.feed(repo));
  }
  return indexed;
}

async function resolveTargetForList(
  kind: ListKind["label"],
  collectionType: string,
  target: string,
  action: string,
): Promise<{ ok: true; ref: { uri: string; cid: string } } | ListActionFailed> {
  const resolved =
    kind === "Accounts"
      ? await resolveAccountProfileRef(target as l.DidString)
      : await resolvePublicRecord(target);
  if (!resolved) {
    return fail("invalid", action, "This item couldn't be resolved.");
  }
  const resolvedValue = "value" in resolved ? resolved.value : null;
  if (!fitsList(collectionType, resolved.uri, resolvedValue)) {
    return fail("invalid", action, "This item doesn't belong in this list.");
  }
  return { ok: true, ref: { uri: resolved.uri, cid: resolved.cid } };
}

function targetMatchesItem(kind: ListKind["label"], target: string, itemUri: string): boolean {
  if (kind === "Accounts") return didOf(itemUri) === target;
  return itemUri === target;
}

/** Creates a new typed list (`org.hypercerts.collection`) using the Hypercerts SDK. */
export async function createList(
  repo: string,
  input: { kind: ListKind["label"]; title: string; description?: string },
): Promise<CreateListResult> {
  const collectionType = COLLECTION_TYPES[input?.kind];
  if (!collectionType) return fail("invalid", "create the list");
  const meta = validateListMeta(input, "create the list");
  if (!meta.ok) return meta;

  return withListAccess(repo, "create the list", "create list", async (session, repoDid) => {
    const created = await createCollection(
      await sdkContext(session),
      {
        title: meta.title,
        type: collectionType,
        description: meta.description || undefined,
      },
      writeTo(session, repoDid),
    );
    const indexed = await waitForIndex(async () => (await getIndexedList(created.uri)) !== null);
    const createdRkey = rkeyOf(created.uri);
    if (indexed) {
      updateTag(tags.projects(repoDid));
      updateTag(tags.feed(repoDid));
    } else {
      await recordPendingList(repoDid, {
        uri: created.uri,
        rkey: createdRkey,
        title: meta.title,
        kind: input.kind,
        itemCount: 0,
        summary: meta.description || null,
      });
    }
    return { ok: true, href: `${workspaceHref(repoDid)}/lists/${createdRkey}`, indexed };
  });
}

/** Updates a list's title and description. */
export async function editList(
  repo: string,
  rkey: string,
  input: { title: string; description: string },
): Promise<EditListResult> {
  if (typeof rkey !== "string" || !isRkey(rkey)) return fail("invalid", "update the list");
  const meta = validateListMeta(input, "update the list");
  if (!meta.ok) return meta;

  return withListAccess(repo, "update the list", "edit list", async (session, repoDid) => {
    const repository = await repositoryFor(session, repoDid);
    const saved = await updateListDetails(repository, rkey, {
      title: meta.title,
      description: meta.description,
    });
    const indexed = await waitAndExpireList(listUri(repoDid, rkey), saved.cid, repoDid, true);
    return { ok: true, indexed };
  });
}

/**
 * Resolves a pasted line (handle, DID, Certified URL, or AT-URI) to the
 * record it names, with its value (an account: its profile record).
 */
async function resolveLine(line: string) {
  const parsed = parseTarget(line);
  if (!parsed) return null;
  if (parsed.kind === "uri") return resolvePublicRecord(parsed.uri);
  if (parsed.kind === "record-path") {
    const did = isDid(parsed.actor) ? parsed.actor : await getDid(parsed.actor);
    if (!did) return null;
    return resolvePublicRecord(`at://${did}/${parsed.collection}/${parsed.rkey}`);
  }
  const did = parsed.kind === "did" ? parsed.did : await getDid(parsed.handle);
  if (!did) return null;
  const ref = await resolveAccountProfileRef(did as l.DidString);
  return ref && { ...ref, value: null };
}

/**
 * Resolves account lines (handles, DIDs, profile URLs) for an endorsement list:
 * reuses any existing endorsement `repoDid` gave the target, or endorses the
 * target automatically so its award record can be added to the list.
 */
async function resolveEndorsementAccountLines(
  session: OAuthSession,
  repoDid: l.DidString,
  repository: Awaited<ReturnType<typeof repositoryFor>>,
  entries: {
    line: string;
    target: { kind: "did"; did: string } | { kind: "handle"; handle: string };
  }[],
): Promise<{
  refs: { uri: string; cid: string }[];
  unresolved: string[];
  wrongKind: string[];
  createdCount: number;
}> {
  const unresolved: string[] = [];
  const wrongKind: string[] = [];
  const refs: { uri: string; cid: string }[] = [];

  const resolvedDids = await Promise.all(
    entries.map(async ({ line, target }) => ({
      line,
      did: target.kind === "did" ? target.did : await getDid(target.handle),
    })),
  );

  const uniqueTargets: l.DidString[] = [];
  const seen = new Set<string>();
  for (const { line, did } of resolvedDids) {
    if (!did) {
      unresolved.push(line);
      continue;
    }
    if (did === repoDid) {
      wrongKind.push(line);
      continue;
    }
    if (seen.has(did)) continue;
    seen.add(did);
    uniqueTargets.push(did as l.DidString);
  }

  if (uniqueTargets.length === 0) {
    return { refs, unresolved, wrongKind, createdCount: 0 };
  }

  const existing = await Promise.all(
    uniqueTargets.map(async (did) => ({
      did,
      endorsement: await getIndexedEndorsement(repoDid, did),
    })),
  );

  const toCreate: l.DidString[] = [];
  for (const item of existing) {
    if (item.endorsement) {
      refs.push({ uri: item.endorsement.uri, cid: item.endorsement.cid });
    } else {
      toCreate.push(item.did);
    }
  }

  const createdSubjects: l.DidString[] = [];
  const createdUris: string[] = [];
  let definitionUri: string | null = null;
  let partialError: unknown = null;

  if (toCreate.length > 0) {
    definitionUri = await findEndorsementDefinition(repository);
    const context = await sdkContext(session);
    const target = writeTo(session, repoDid);
    try {
      for (const subjectDid of toCreate) {
        const made = await awardBadge(
          context,
          {
            definition: definitionUri
              ? { uri: definitionUri }
              : { title: PLAIN_ENDORSEMENT, badgeType: ENDORSEMENT_BADGE_TYPE },
            subject: { did: subjectDid },
          },
          target,
        );
        definitionUri ??= made.definition.uri;
        refs.push({ uri: made.uri, cid: made.cid });
        createdUris.push(made.uri);
        createdSubjects.push(subjectDid);
      }
    } catch (err) {
      partialError = err;
    } finally {
      if (createdUris.length > 0) {
        await Promise.all(createdUris.map((uri) => waitForIndex(() => badgeAwardIndexed(uri))));
        updateTag(tags.badges(repoDid));
        if (definitionUri) updateTag(tags.badge(definitionUri));
        updateTag(tags.endorsements(repoDid));
        updateTag(tags.feed(repoDid));
        for (const subjectDid of createdSubjects) {
          updateTag(tags.endorsements(subjectDid));
          updateTag(tags.feed(subjectDid));
        }
      }
    }
  }

  if (partialError) {
    if (createdUris.length > 0) {
      logError("[write] addListItems auto-endorsement partial write", partialError, {
        createdCount: createdUris.length,
      });
      throw new WriteError("unknown", "addListItems auto-endorsement partial write");
    }
    throw partialError;
  }

  return { refs, unresolved, wrongKind, createdCount: createdUris.length };
}

/** Adds one or many pasted items (handles, DIDs, Certified URLs, or AT-URIs) to a list. */
export async function addListItems(
  repo: string,
  rkey: string,
  rawLines: string[],
): Promise<AddListItemsResult> {
  if (
    typeof rkey !== "string" ||
    !isRkey(rkey) ||
    !Array.isArray(rawLines) ||
    rawLines.length === 0 ||
    rawLines.length > 100 ||
    rawLines.some((line) => typeof line !== "string")
  ) {
    return fail("invalid", "add items");
  }

  return withListAccess(repo, "add items", "add list items", async (session, repoDid) => {
    const cleaned = [...new Set(rawLines.map((line) => line.trim()).filter(Boolean))];
    if (cleaned.length === 0) return fail("invalid", "add items", "Paste at least one item.");

    const repository = await repositoryFor(session, repoDid);
    const list = await repository.getRecord("org.hypercerts.collection" as l.NsidString, rkey);
    if (!list) return fail("invalid", "add items", "This list no longer exists.");

    const isEndorsementList = list.value.type === "list:endorsements";
    const accountEntries: {
      line: string;
      target: { kind: "did"; did: string } | { kind: "handle"; handle: string };
    }[] = [];
    const standardLines: string[] = [];

    for (const line of cleaned) {
      const parsed = isEndorsementList ? parseTarget(line) : null;
      if (parsed && (parsed.kind === "handle" || parsed.kind === "did")) {
        accountEntries.push({ line, target: parsed });
      } else {
        standardLines.push(line);
      }
    }

    const resolved = await Promise.all(
      standardLines.map(async (line) => ({ line, record: await resolveLine(line) })),
    );
    const unresolved = resolved.filter((entry) => !entry.record).map((entry) => entry.line);
    // Found, but not what this list holds (an activity pasted into a projects list).
    const wrongKind: string[] = [];
    const refs = resolved.flatMap(({ line, record }) => {
      if (!record) return [];
      if (!fitsList(list.value.type, record.uri, record.value)) {
        wrongKind.push(line);
        return [];
      }
      return [{ uri: record.uri, cid: record.cid }];
    });

    let createdEndorsements = 0;
    if (accountEntries.length > 0) {
      const accountResult = await resolveEndorsementAccountLines(
        session,
        repoDid,
        repository,
        accountEntries,
      );
      refs.push(...accountResult.refs);
      unresolved.push(...accountResult.unresolved);
      wrongKind.push(...accountResult.wrongKind);
      createdEndorsements = accountResult.createdCount;
    }

    if (refs.length === 0) {
      return { ok: true, added: 0, skipped: 0, unresolved, wrongKind, indexed: true };
    }

    let addResult: Awaited<ReturnType<typeof addItemsToList>>;
    try {
      // If endorsements were just written + awaited, let addItemsToList read fresh list state.
      addResult = await addItemsToList(
        repository,
        rkey,
        refs,
        createdEndorsements > 0 ? undefined : list,
      );
    } catch (err) {
      if (createdEndorsements > 0) {
        logError("[write] addListItems list update failed after auto-endorsement", err, {
          createdEndorsements,
        });
        throw new WriteError("unknown", "addListItems failed after auto-endorsement");
      }
      throw err;
    }
    const { stored, added, skipped } = addResult;
    const indexed =
      added === 0 ? true : await waitAndExpireList(listUri(repoDid, rkey), stored.cid, repoDid);
    if (added > 0 && indexed) {
      await clearPendingListItems(
        listUri(repoDid, rkey),
        refs.map((ref) => ref.uri),
      );
    } else if (!indexed && added > 0) {
      const isProfileCol = (col?: string) =>
        col === "app.certified.actor.profile" || col === "app.bsky.actor.profile";
      const accountDids = [
        ...new Set([
          repoDid,
          ...refs.flatMap((ref) => {
            const [, , did, col] = ref.uri.split("/");
            return isProfileCol(col) && did ? [did] : [];
          }),
        ]),
      ];
      const cards = new Map(
        (await getActorCards(accountDids).catch(() => [])).map((c) => [c.did, c]),
      );
      const pendingItems = refs.map((ref): { uri: string; item?: ListItem } => {
        const [, , did, col] = ref.uri.split("/");
        if (isProfileCol(col) && did) {
          const actor = cards.get(did) ?? {
            did,
            handle: null,
            displayName: did,
            description: null,
            avatarUrl: null,
            isOrganization: false,
          };
          return { uri: ref.uri, item: { kind: "account", uri: ref.uri, actor } };
        }
        if (col === "app.certified.badge.award" && did) {
          const issuer = cards.get(did) ?? {
            did,
            handle: null,
            displayName: did,
            description: null,
            avatarUrl: null,
            isOrganization: false,
          };
          return {
            uri: ref.uri,
            item: {
              kind: "endorsement",
              uri: ref.uri,
              issuer,
              subject: null,
              date: formatDate(new Date().toISOString()),
            },
          };
        }
        return { uri: ref.uri };
      });
      await recordPendingListItemsAdded(listUri(repoDid, rkey), pendingItems);
    }
    return { ok: true, added, skipped, unresolved, wrongKind, indexed };
  });
}

/** Removes selected item URIs from a list. */
export async function removeListItems(
  repo: string,
  rkey: string,
  uris: string[],
): Promise<RemoveListItemsResult> {
  if (
    typeof rkey !== "string" ||
    !isRkey(rkey) ||
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > 500 ||
    uris.some((uri) => typeof uri !== "string" || !isAtUri(uri))
  ) {
    return fail("invalid", "remove items");
  }

  return withListAccess(repo, "remove items", "remove list items", async (session, repoDid) => {
    const repository = await repositoryFor(session, repoDid);
    const { stored, removed } = await removeItemsFromList(repository, rkey, new Set(uris));
    const indexed =
      removed === 0 ? true : await waitAndExpireList(listUri(repoDid, rkey), stored.cid, repoDid);
    if (removed > 0) {
      if (indexed) {
        await clearPendingListItems(listUri(repoDid, rkey), uris);
      } else {
        await recordPendingListItemsRemoved(listUri(repoDid, rkey), uris);
      }
    }
    return { ok: true, removed, indexed };
  });
}

/**
 * Removes selected URIs from an endorsement list AND permanently deletes any
 * selected `app.certified.badge.award` records owned by `repo`.
 */
export async function removeAndDeleteEndorsements(
  repo: string,
  rkey: string,
  items: Array<{ uri: string; subjectDid?: string }>,
): Promise<RemoveAndDeleteEndorsementsResult> {
  if (
    typeof rkey !== "string" ||
    !isRkey(rkey) ||
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > 500 ||
    items.some(
      (item) =>
        !item ||
        typeof item !== "object" ||
        typeof item.uri !== "string" ||
        !isAtUri(item.uri) ||
        (item.subjectDid !== undefined &&
          (typeof item.subjectDid !== "string" || !isDid(item.subjectDid))),
    )
  ) {
    return fail("invalid", "remove and delete items");
  }

  return withListAccess(
    repo,
    "remove and delete items",
    "remove and delete list endorsements",
    async (session, repoDid) => {
      const repository = await repositoryFor(session, repoDid);
      const uris = items.map((item) => item.uri);
      const { stored, removed } = await removeItemsFromList(repository, rkey, new Set(uris));

      const ownAwards = uris.flatMap((uri) => {
        const [, , did, collection, awardRkey] = uri.split("/");
        if (did !== repoDid || collection !== "app.certified.badge.award" || !isRkey(awardRkey)) {
          return [];
        }
        return [{ uri, rkey: awardRkey }];
      });

      let deleted = 0;
      const definitions: (string | null)[] = [];
      try {
        for (const award of ownAwards) {
          definitions.push(await deleteBadgeAward(repository, award.rkey));
          deleted += 1;
        }
      } catch (err) {
        logError("[write] removeAndDeleteEndorsements failed after list update", err, {
          removed,
          deleted,
        });
        throw new WriteError("unknown", "removeAndDeleteEndorsements partially completed");
      }

      const indexed =
        removed === 0 ? true : await waitAndExpireList(listUri(repoDid, rkey), stored.cid, repoDid);

      if (removed > 0) {
        if (indexed) {
          await clearPendingListItems(listUri(repoDid, rkey), uris);
        } else {
          await recordPendingListItemsRemoved(listUri(repoDid, rkey), uris);
        }
      }

      if (deleted > 0) {
        const awardsIndexed = await waitForIndex(async () => {
          const checks = await Promise.all(ownAwards.map((award) => badgeAwardIndexed(award.uri)));
          return checks.every((stillIndexed) => !stillIndexed);
        });
        if (awardsIndexed) {
          await clearPendingEndorsementGiven(
            repoDid,
            ownAwards.map((award) => award.uri),
          );
          updateTag(tags.endorsements(repoDid));
          updateTag(tags.badges(repoDid));
          updateTag(tags.feed(repoDid));
          updateTag(tags.explore());
          for (const subjectDid of new Set(
            items.map((item) => item.subjectDid).filter((d): d is string => Boolean(d)),
          )) {
            updateTag(tags.endorsements(subjectDid));
            updateTag(tags.badges(subjectDid));
            updateTag(tags.feed(subjectDid));
          }
          for (const def of new Set(definitions.filter((d): d is string => Boolean(d)))) {
            updateTag(tags.badge(def));
          }
        } else {
          await Promise.all(
            ownAwards.map((award) => recordPendingEndorsementRevoked(repoDid, award.uri)),
          );
        }
      }

      return { ok: true, removed, deleted, indexed };
    },
  );
}

/** Deletes a list record from `repo`. The items themselves are untouched. */
export async function deleteList(repo: string, rkey: string): Promise<DeleteListResult> {
  if (typeof rkey !== "string" || !isRkey(rkey)) return fail("invalid", "delete the list");

  return withListAccess(repo, "delete the list", "delete list", async (session, repoDid) => {
    const repository = await repositoryFor(session, repoDid);
    await deleteCollectionRecord(repository, rkey);
    const uri = listUri(repoDid, rkey);
    const indexed = await waitForIndex(async () => (await getIndexedList(uri)) === null);
    if (indexed) {
      await clearPendingList(repoDid, uri);
      updateTag(tags.list(uri));
      updateTag(tags.projects(repoDid));
      updateTag(tags.feed(repoDid));
    } else {
      await recordPendingListDelete(repoDid, uri);
    }
    return { ok: true, href: `${workspaceHref(repoDid)}/lists`, indexed };
  });
}

/**
 * Reads `repo`'s lists of `kind` (`Accounts`, `Activities`, `Projects`) and
 * whether each already contains `target` (a DID for Accounts, else an AT-URI).
 */
export async function getListsForItem(
  repo: string,
  kind: ListKind["label"],
  target: string,
): Promise<ListsForItemResult> {
  const collectionType = COLLECTION_TYPES[kind];
  const validTarget = kind === "Accounts" ? isDid(target) : isAtUri(target);
  if (!collectionType || !validTarget) return fail("invalid", "load lists");

  return withListAccess(repo, "load lists", "load lists for item", async (_session, repoDid) => {
    const lists = await getIndexedListsByType(repoDid, collectionType);
    return {
      ok: true,
      lists: lists.map((list) => ({
        uri: list.uri,
        rkey: list.rkey,
        title: list.title,
        itemCount: list.itemCount,
        included: list.itemUris.some((itemUri) => targetMatchesItem(kind, target, itemUri)),
      })),
    };
  });
}

/** Adds or removes `target` (DID for accounts, AT-URI for records) in list `rkey` of `repo`. */
export async function setListMembership(
  repo: string,
  rkey: string,
  input: { kind: ListKind["label"]; target: string; include: boolean },
): Promise<ToggleListItemResult> {
  const validTarget =
    input?.kind === "Accounts" ? isDid(input.target) : isAtUri(input?.target ?? "");
  if (
    typeof rkey !== "string" ||
    !isRkey(rkey) ||
    !COLLECTION_TYPES[input?.kind] ||
    !validTarget ||
    typeof input.include !== "boolean"
  ) {
    return fail("invalid", "update the list");
  }

  return withListAccess(repo, "update the list", "toggle list item", async (session, repoDid) => {
    const repository = await repositoryFor(session, repoDid);
    const uri = listUri(repoDid, rkey);
    const expectedType = COLLECTION_TYPES[input.kind];
    const existing = await repository.getRecord("org.hypercerts.collection" as l.NsidString, rkey);
    if (!existing) return fail("invalid", "update the list", "This list no longer exists.");
    if (existing.value.type !== expectedType) {
      return fail("invalid", "update the list", "This list doesn't hold this type of item.");
    }

    if (input.include) {
      const target = await resolveTargetForList(
        input.kind,
        expectedType,
        input.target,
        "add to the list",
      );
      if (!target.ok) return target;
      const { stored, added } = await addItemsToList(repository, rkey, [target.ref], existing);
      const indexed = added === 0 ? true : await waitAndExpireList(uri, stored.cid, repoDid);
      return { ok: true, included: true, indexed };
    }

    const items = Array.isArray(existing.value.items) ? existing.value.items : [];
    const matchingUris = items
      .map((item) => (item as { itemIdentifier?: { uri?: string } })?.itemIdentifier?.uri)
      .filter((itemUri): itemUri is string =>
        typeof itemUri === "string" ? targetMatchesItem(input.kind, input.target, itemUri) : false,
      );
    if (matchingUris.length === 0) return { ok: true, included: false, indexed: true };

    const { stored, removed } = await removeItemsFromList(
      repository,
      rkey,
      new Set(matchingUris),
      existing,
    );
    const indexed = removed === 0 ? true : await waitAndExpireList(uri, stored.cid, repoDid);
    return { ok: true, included: false, indexed };
  });
}

/** Creates a new list of `kind` in `repo` and immediately adds `target` to it. */
export async function createListWithItem(
  repo: string,
  input: { kind: ListKind["label"]; title: string; target: string },
): Promise<CreateListWithItemResult> {
  const collectionType = COLLECTION_TYPES[input?.kind];
  const validTarget =
    input?.kind === "Accounts" ? isDid(input.target) : isAtUri(input?.target ?? "");
  if (!collectionType || !validTarget) return fail("invalid", "create the list");
  const meta = validateListMeta(input, "create the list");
  if (!meta.ok) return meta;

  return withListAccess(
    repo,
    "create the list",
    "create list with item",
    async (session, repoDid) => {
      const target = await resolveTargetForList(
        input.kind,
        collectionType,
        input.target,
        "create the list",
      );
      if (!target.ok) return target;

      const created = await createCollection(
        await sdkContext(session),
        { title: meta.title, type: collectionType },
        writeTo(session, repoDid),
      );
      const rkey = rkeyOf(created.uri);
      let storedCid = created.cid;
      try {
        const repository = await repositoryFor(session, repoDid);
        const { stored } = await addItemsToList(repository, rkey, [target.ref]);
        storedCid = stored.cid;
      } catch (addErr) {
        updateTag(tags.list(created.uri));
        updateTag(tags.projects(repoDid));
        updateTag(tags.feed(repoDid));
        const mapped = mapError(addErr, "add initial list item");
        const createdList: ListMembershipRow = {
          uri: created.uri,
          rkey,
          title: meta.title,
          itemCount: 0,
          included: false,
        };
        const message =
          mapped.reason === "unknown"
            ? `Created "${meta.title}", but couldn't confirm whether this item was added. Reload to check.`
            : `Created "${meta.title}", but couldn't add this item to it. Select it in the list above to try again.`;
        return { ...fail(mapped.reason, "add to the new list", message), createdList };
      }
      const indexed = await waitAndExpireList(created.uri, storedCid, repoDid, true);
      return {
        ok: true,
        list: { uri: created.uri, rkey, title: meta.title, itemCount: 1, included: true },
        indexed,
      };
    },
  );
}
