"use server";

// Workspace → Lists actions: creating, editing, adding/removing items, and
// deleting typed lists (`org.hypercerts.collection`) using
// `@hypercerts-org/sdk/collection`.

import type { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, org } from "@hypercerts-org/lexicon";
import { awardBadge, deleteBadgeAward } from "@hypercerts-org/sdk/badge";
import {
  addCollectionItems,
  createCollection,
  deleteCollection,
  removeCollectionItems,
  updateCollection,
} from "@hypercerts-org/sdk/collection";
import { trackServerEvent } from "@/lib/analytics";
import { countInWindow, StoreUnavailableError } from "@/lib/auth/valkey";
import { tags } from "@/lib/hypercerts/cache";
import { waitAndExpire } from "@/lib/hypercerts/index-refresh";
import {
  badgeAwardIndexed,
  getIndexedEndorsement,
  getIndexedList,
  getIndexedListsByType,
} from "@/lib/hypercerts/queries";
import {
  awardedBadgeUri,
  findEndorsementDefinition,
  type ReadRepository,
  readRepositoryFor,
  resolveAccountProfileRef,
  resolvePublicRecord,
} from "@/lib/hypercerts/repo-reads";
import { parseTarget } from "@/lib/hypercerts/resolve-target";
import { editFailureReason, sdkContext, type WriteFailure, writeTo } from "@/lib/hypercerts/sdk";
import { didOf, ENDORSEMENT_BADGE_TYPE, PLAIN_ENDORSEMENT, rkeyOf } from "@/lib/hypercerts/views";
import { authorizeWrite } from "@/lib/hypercerts/write-access";
import { getDid } from "@/lib/identity";
import { fitsList, isListType, type ListKind } from "@/lib/lists";
import { logError } from "@/lib/log";
import { checkProjectField } from "@/lib/project-rules";
import { workspaceHref } from "@/lib/routes";
import { isAtUri, isDid, isRkey } from "@/lib/validate";

const COLLECTION = org.hypercerts.collection.$type;
const AWARD_COLLECTION = app.certified.badge.award.$type;
const MAX_DESCRIPTION_LENGTH = 10_000;
const MAX_LIST_ITEMS = 1000;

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
  | ListActionFailed;

function listUri(repo: string, rkey: string) {
  return `at://${repo}/${COLLECTION}/${rkey}`;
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
  // A list is an org.hypercerts.collection, as a project is: same title limit.
  if (checkProjectField.title({ value: title })) {
    return fail("invalid", action, "Name must be 80 characters or fewer.");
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
    const access = await authorizeWrite(repo, "member");
    if (!access.ok) return fail(access.reason, action);
    return await work(access.session, repo as l.DidString);
  } catch (err) {
    return fail(editFailureReason(err, logWhat), action);
  }
}

/**
 * Waits for the index to show list `uri` at `cid`, then expires it and the
 * account's lists (`expireActor`: and its feed).
 */
function waitAndExpireList(uri: string, cid: string, repo: string, expireActor = false) {
  return waitAndExpire(
    async () => (await getIndexedList(uri))?.cid === cid,
    [tags.list(uri), tags.projects(repo), ...(expireActor ? [tags.feed(repo)] : [])],
  );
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

function itemUrisOf(value: Record<string, unknown>): string[] {
  const items = Array.isArray(value.items) ? value.items : [];
  return items
    .map((item) => (item as { itemIdentifier?: { uri?: unknown } })?.itemIdentifier?.uri)
    .filter((itemUri): itemUri is string => typeof itemUri === "string");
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
    const indexed = await waitAndExpire(
      async () => (await getIndexedList(created.uri)) !== null,
      [tags.projects(repoDid), tags.feed(repoDid)],
    );
    await trackServerEvent("Create list", {
      props: { kind: input.kind, scope: session.did === repoDid ? "personal" : "organization" },
    });
    return { ok: true, href: `${workspaceHref(repoDid)}/lists/${rkeyOf(created.uri)}`, indexed };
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
    const repository = await readRepositoryFor(session, repoDid);
    const current = await repository.getRecord(COLLECTION, rkey);
    if (!current) return fail("invalid", "update the list", "This list no longer exists.");
    if (!isListType(current.value.type)) {
      return fail("invalid", "update the list", "This collection is not a list.");
    }

    const uri = listUri(repoDid, rkey);
    const saved = await updateCollection(
      await sdkContext(session),
      {
        collection: { uri, cid: current.cid },
        title: meta.title,
        description: meta.description || null,
        ...(meta.description ? {} : { shortDescription: null }),
      },
      writeTo(session, repoDid),
    );
    const indexed = await waitAndExpireList(uri, saved.cid, repoDid, true);
    await trackServerEvent("Edit list", {
      props: { scope: session.did === repoDid ? "personal" : "organization" },
    });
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
 * For an Endorsements list (`list:endorsements`), pasting an account handle/DID
 * finds an existing endorsement from `repoDid` to that account, or names the
 * account as one to endorse. Reads only: nothing is written here, so every
 * check that can refuse the request runs before `createEndorsements`.
 */
async function resolveEndorsementAccountLines(
  repoDid: l.DidString,
  entries: {
    line: string;
    target: { kind: "did"; did: string } | { kind: "handle"; handle: string };
  }[],
): Promise<{
  uris: string[];
  toEndorse: l.DidString[];
  unresolved: string[];
  wrongKind: string[];
}> {
  const unresolved: string[] = [];
  const wrongKind: string[] = [];
  const uris: string[] = [];
  const toEndorse: l.DidString[] = [];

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

  const existing = await Promise.all(
    uniqueTargets.map(async (did) => ({
      did,
      endorsement: await getIndexedEndorsement(repoDid, did),
    })),
  );
  for (const item of existing) {
    if (item.endorsement) uris.push(item.endorsement.uri);
    else toEndorse.push(item.did);
  }

  return { uris, toEndorse, unresolved, wrongKind };
}

// upstream: sdk-awards-as-items
/**
 * Endorses each of `subjects` from `repoDid` (with `@hypercerts-org/sdk/badge`),
 * then waits for the index and expires the endorsement pages. If an award fails
 * after others were written, the outcome is partial: `partial` is set and the
 * error logged. If the first fails, nothing was written and the error is thrown.
 */
async function createEndorsements(
  session: OAuthSession,
  repoDid: l.DidString,
  repository: ReadRepository,
  subjects: l.DidString[],
): Promise<{ uris: string[]; partial: boolean }> {
  const createdSubjects: l.DidString[] = [];
  const createdUris: string[] = [];
  let definitionUri = await findEndorsementDefinition(repository);
  const context = await sdkContext(session);
  const target = writeTo(session, repoDid);
  let partialError: unknown = null;
  try {
    for (const subjectDid of subjects) {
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
      createdUris.push(made.uri);
      createdSubjects.push(subjectDid);
    }
  } catch (err) {
    if (createdUris.length === 0) throw err;
    partialError = err;
  } finally {
    if (createdUris.length > 0) {
      await waitAndExpire(
        async () => (await Promise.all(createdUris.map(badgeAwardIndexed))).every(Boolean),
        [
          tags.badges(repoDid),
          ...(definitionUri ? [tags.badge(definitionUri)] : []),
          tags.endorsements(repoDid),
          tags.feed(repoDid),
          ...createdSubjects.flatMap((subjectDid) => [
            tags.endorsements(subjectDid),
            tags.feed(subjectDid),
          ]),
        ],
      );
    }
  }
  if (partialError) {
    logError("[write] addListItems auto-endorsement partial write", partialError, {
      createdCount: createdUris.length,
    });
  }
  return { uris: createdUris, partial: partialError !== null };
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

    const repository = await readRepositoryFor(session, repoDid);
    const list = await repository.getRecord(COLLECTION, rkey);
    if (!list) return fail("invalid", "add items", "This list no longer exists.");
    if (!isListType(list.value.type)) {
      return fail("invalid", "add items", "This collection is not a list.");
    }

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
    const candidateUris = resolved.flatMap(({ line, record }) => {
      if (!record) return [];
      if (!fitsList(list.value.type, record.uri, record.value)) {
        wrongKind.push(line);
        return [];
      }
      return [record.uri];
    });

    // Accounts not yet endorsed get an endorsement, written only after every
    // check that can refuse the request has passed.
    let toEndorse: l.DidString[] = [];
    if (accountEntries.length > 0) {
      const accountResult = await resolveEndorsementAccountLines(repoDid, accountEntries);
      candidateUris.push(...accountResult.uris);
      unresolved.push(...accountResult.unresolved);
      wrongKind.push(...accountResult.wrongKind);
      toEndorse = accountResult.toEndorse;
    }

    const existingUris = new Set(itemUrisOf(list.value));
    const existingCount = Array.isArray(list.value.items) ? list.value.items.length : 0;
    const toAdd: string[] = [];
    let skipped = 0;
    for (const candidateUri of candidateUris) {
      if (existingUris.has(candidateUri)) {
        skipped++;
        continue;
      }
      existingUris.add(candidateUri);
      toAdd.push(candidateUri);
    }

    if (toAdd.length === 0 && toEndorse.length === 0) {
      return { ok: true, added: 0, skipped, unresolved, wrongKind, indexed: true };
    }
    // Each new endorsement becomes one new item.
    if (existingCount + toAdd.length + toEndorse.length > MAX_LIST_ITEMS) {
      return fail("invalid", "add items", `A list can hold at most ${MAX_LIST_ITEMS} items.`);
    }

    let createdEndorsements = 0;
    if (toEndorse.length > 0) {
      const created = await createEndorsements(session, repoDid, repository, toEndorse);
      // Some endorsements were written, then one failed: reload to see which.
      if (created.partial) return fail("unknown", "add items");
      toAdd.push(...created.uris);
      createdEndorsements = created.uris.length;
    }

    const uri = listUri(repoDid, rkey);
    let stored: Awaited<ReturnType<typeof addCollectionItems>>;
    try {
      stored = await addCollectionItems(
        await sdkContext(session),
        {
          collection: { uri, cid: list.cid },
          items: toAdd.map((itemUri) => ({ uri: itemUri })),
        },
        writeTo(session, repoDid),
      );
    } catch (err) {
      if (createdEndorsements > 0) {
        logError("[write] addListItems list update failed after auto-endorsement", err, {
          createdEndorsements,
        });
        return fail("unknown", "add items");
      }
      throw err;
    }
    const indexed = await waitAndExpireList(uri, stored.cid, repoDid);
    await trackServerEvent("Edit list", {
      props: { action: "add_items", scope: session.did === repoDid ? "personal" : "organization" },
    });
    return { ok: true, added: toAdd.length, skipped, unresolved, wrongKind, indexed };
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
    const repository = await readRepositoryFor(session, repoDid);
    const current = await repository.getRecord(COLLECTION, rkey);
    if (!current) return fail("invalid", "remove items", "This list no longer exists.");
    if (!isListType(current.value.type)) {
      return fail("invalid", "remove items", "This collection is not a list.");
    }

    const uri = listUri(repoDid, rkey);
    const result = await removeCollectionItems(
      await sdkContext(session),
      { collection: { uri, cid: current.cid }, items: uris.map((itemUri) => ({ uri: itemUri })) },
      writeTo(session, repoDid),
    );
    const indexed = result.removed === 0 ? true : await waitAndExpireList(uri, result.cid, repoDid);
    if (result.removed > 0) {
      await trackServerEvent("Edit list", {
        props: {
          action: "remove_items",
          scope: session.did === repoDid ? "personal" : "organization",
        },
      });
    }
    return { ok: true, removed: result.removed, indexed };
  });
}

const MAX_BULK_DELETE_ENDORSEMENTS = 200;
const MAX_BULK_DELETE_CALLS_PER_MINUTE = 5;

async function withinBulkDeleteLimit(callerDid: string): Promise<boolean> {
  try {
    return (
      (await countInWindow(`write:list-bulk-delete:${callerDid}`, 60)) <=
      MAX_BULK_DELETE_CALLS_PER_MINUTE
    );
  } catch (err) {
    if (err instanceof StoreUnavailableError) return true;
    throw err;
  }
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
    items.length > MAX_BULK_DELETE_ENDORSEMENTS ||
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
    "remove and delete endorsements",
    async (session, repoDid) => {
      if (!(await withinBulkDeleteLimit(session.did))) {
        return fail("unavailable", "remove and delete items");
      }

      const repository = await readRepositoryFor(session, repoDid);
      const current = await repository.getRecord(COLLECTION, rkey);
      if (!current) {
        return fail("invalid", "remove and delete items", "This list no longer exists.");
      }
      if (current.value.type !== "list:endorsements") {
        return fail(
          "invalid",
          "remove and delete items",
          "This collection is not an endorsement list.",
        );
      }

      const rawItems = Array.isArray(current.value.items) ? current.value.items : [];
      const listedUris = new Set(
        rawItems.flatMap((entry) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as { itemIdentifier?: { uri?: unknown } }).itemIdentifier
              : undefined;
          return typeof item?.uri === "string" ? [item.uri] : [];
        }),
      );
      const uri = listUri(repoDid, rkey);
      const uris = [...new Set(items.map((item) => item.uri))];
      const context = await sdkContext(session);
      const targetOpt = writeTo(session, repoDid);

      const removeResult = await removeCollectionItems(
        context,
        { collection: { uri, cid: current.cid }, items: uris.map((itemUri) => ({ uri: itemUri })) },
        targetOpt,
      );

      const ownAwards = uris.flatMap((itemUri) => {
        if (!listedUris.has(itemUri)) return [];
        const [, , did, col, awardRkey] = itemUri.split("/");
        if (did === repoDid && col === AWARD_COLLECTION && awardRkey && isRkey(awardRkey)) {
          return [{ uri: itemUri, rkey: awardRkey }];
        }
        return [];
      });

      const definitions: (string | null)[] = [];
      let deleted = 0;
      try {
        for (const award of ownAwards) {
          const definition = await awardedBadgeUri(repository, award.rkey);
          await deleteBadgeAward(context, { award: { uri: award.uri } }, targetOpt);
          definitions.push(definition);
          deleted++;
        }
      } catch (err) {
        // Items were already removed or earlier awards deleted: never report a
        // partial multi-step write as a clean failure.
        if (removeResult.removed > 0 || deleted > 0) {
          logError("[write] remove and delete endorsements partially failed", err, {
            removed: removeResult.removed,
            deleted,
          });
          return fail("unknown", "remove and delete items");
        }
        throw err;
      }

      const indexed =
        removeResult.removed === 0 ? true : await waitAndExpireList(uri, removeResult.cid, repoDid);

      if (deleted > 0) {
        const subjectDids = new Set(
          items.map((item) => item.subjectDid).filter((d): d is string => Boolean(d)),
        );
        const lastAward = ownAwards[ownAwards.length - 1];
        await waitAndExpire(
          async () => !(await badgeAwardIndexed(lastAward.uri)),
          [
            tags.endorsements(repoDid),
            tags.badges(repoDid),
            tags.feed(repoDid),
            tags.explore(),
            ...[...subjectDids].flatMap((subjectDid) => [
              tags.endorsements(subjectDid),
              tags.badges(subjectDid),
              tags.feed(subjectDid),
            ]),
            ...[...new Set(definitions.filter((d): d is string => Boolean(d)))].map((def) =>
              tags.badge(def),
            ),
          ],
        );
      }

      if (removeResult.removed > 0 || deleted > 0) {
        await trackServerEvent("Edit list", {
          props: {
            action: "remove_items",
            scope: session.did === repoDid ? "personal" : "organization",
          },
        });
      }
      return { ok: true, removed: removeResult.removed, deleted, indexed };
    },
  );
}

/** Deletes a list record from `repo`. The items themselves are untouched. */
export async function deleteList(repo: string, rkey: string): Promise<DeleteListResult> {
  if (typeof rkey !== "string" || !isRkey(rkey)) return fail("invalid", "delete the list");

  return withListAccess(repo, "delete the list", "delete list", async (session, repoDid) => {
    const repository = await readRepositoryFor(session, repoDid);
    const current = await repository.getRecord(COLLECTION, rkey);
    if (current && !isListType(current.value.type)) {
      return fail("invalid", "delete the list", "This collection is not a list.");
    }

    const uri = listUri(repoDid, rkey);
    if (current) {
      await deleteCollection(
        await sdkContext(session),
        { collection: { uri } },
        writeTo(session, repoDid),
      );
    }
    const indexed = await waitAndExpire(
      async () => (await getIndexedList(uri)) === null,
      [tags.list(uri), tags.projects(repoDid), tags.feed(repoDid)],
    );
    if (current) {
      await trackServerEvent("Delete list", {
        props: { scope: session.did === repoDid ? "personal" : "organization" },
      });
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
    const repository = await readRepositoryFor(session, repoDid);
    const uri = listUri(repoDid, rkey);
    const expectedType = COLLECTION_TYPES[input.kind];
    const existing = await repository.getRecord(COLLECTION, rkey);
    if (!existing) return fail("invalid", "update the list", "This list no longer exists.");
    if (existing.value.type !== expectedType) {
      return fail("invalid", "update the list", "This list doesn't hold this type of item.");
    }

    const existingItemUris = itemUrisOf(existing.value);
    if (input.include) {
      const target = await resolveTargetForList(
        input.kind,
        expectedType,
        input.target,
        "add to the list",
      );
      if (!target.ok) return target;
      if (existingItemUris.includes(target.ref.uri)) {
        return { ok: true, included: true, indexed: true };
      }
      const existingCount = Array.isArray(existing.value.items) ? existing.value.items.length : 0;
      if (existingCount + 1 > MAX_LIST_ITEMS) {
        return fail(
          "invalid",
          "add to the list",
          `A list can hold at most ${MAX_LIST_ITEMS} items.`,
        );
      }
      const stored = await addCollectionItems(
        await sdkContext(session),
        { collection: { uri, cid: existing.cid }, items: [{ uri: target.ref.uri }] },
        writeTo(session, repoDid),
      );
      const indexed = await waitAndExpireList(uri, stored.cid, repoDid);
      await trackServerEvent("Edit list", {
        props: {
          action: "add_items",
          scope: session.did === repoDid ? "personal" : "organization",
        },
      });
      return { ok: true, included: true, indexed };
    }

    const matchingUris = existingItemUris.filter((itemUri) =>
      targetMatchesItem(input.kind, input.target, itemUri),
    );
    if (matchingUris.length === 0) return { ok: true, included: false, indexed: true };

    const result = await removeCollectionItems(
      await sdkContext(session),
      {
        collection: { uri, cid: existing.cid },
        items: matchingUris.map((itemUri) => ({ uri: itemUri })),
      },
      writeTo(session, repoDid),
    );
    const indexed = result.removed === 0 ? true : await waitAndExpireList(uri, result.cid, repoDid);
    if (result.removed > 0) {
      await trackServerEvent("Edit list", {
        props: {
          action: "remove_items",
          scope: session.did === repoDid ? "personal" : "organization",
        },
      });
    }
    return { ok: true, included: false, indexed };
  });
}

/** Creates a new list of `kind` in `repo` with `target` as its initial item in one write. */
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
        {
          title: meta.title,
          type: collectionType,
          items: [{ uri: target.ref.uri }],
        },
        writeTo(session, repoDid),
      );
      const rkey = rkeyOf(created.uri);
      const indexed = await waitAndExpireList(created.uri, created.cid, repoDid, true);
      await trackServerEvent("Create list", {
        props: { kind: input.kind, scope: session.did === repoDid ? "personal" : "organization" },
      });
      return {
        ok: true,
        list: { uri: created.uri, rkey, title: meta.title, itemCount: 1, included: true },
        indexed,
      };
    },
  );
}
