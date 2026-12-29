"use server";

// Workspace → Lists actions: creating, editing, adding/removing items, and
// deleting typed lists (`org.hypercerts.collection`) using
// `@hypercerts-org/sdk/collection`.

import { l } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { app, org } from "@hypercerts-org/lexicon";
import { deleteBadgeAward } from "@hypercerts-org/sdk/badge";
import {
  addCollectionItems,
  type CollectionInput,
  createCollection,
  deleteCollection,
  removeCollectionItems,
  type UpdateCollectionInput,
  updateCollection,
} from "@hypercerts-org/sdk/collection";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import type { AtUri, Did } from "@/lib/records/identifiers";
import {
  getItemUris,
  isListType,
  type ListKind,
  MAX_ADDED_LIST_ITEMS,
  MAX_DELETED_ENDORSEMENTS,
  MAX_LIST_ITEMS,
} from "@/lib/records/lists";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { tags } from "@/server/hypercerts/cache";
import {
  getIndexedList,
  getIndexedListsByType,
  isBadgeAwardIndexed,
} from "@/server/hypercerts/queries";
import { getCollectionFromUri, getDidFromUri, getRkeyFromUri } from "@/server/hypercerts/views";
import {
  atUri,
  did,
  parseInput,
  rkey as recordKey,
  text,
} from "@/server/hypercerts/write/action-input";
import { endorseAll, getEndorsementTags } from "@/server/hypercerts/write/endorsements";
import { waitAndExpire } from "@/server/hypercerts/write/index-refresh";
import { resolveListLines } from "@/server/hypercerts/write/list-lines";
import { getReadRepository, readAwardedBadgeUri } from "@/server/hypercerts/write/repo-reads";
import { getEditFailure, getSdkContext, getWriteOptions } from "@/server/hypercerts/write/sdk";
import { authorizeWrite } from "@/server/hypercerts/write/write-access";
import {
  type ActionFailed,
  type ActionFailure,
  buildFailure,
  buildInvalidFailure,
  buildTooFastFailure,
} from "@/server/hypercerts/write/write-messages";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";

const COLLECTION = org.hypercerts.collection.$type;
const AWARD_COLLECTION = app.certified.badge.award.$type;
const MAX_BULK_DELETE_CALLS_PER_MINUTE = 5;

const COLLECTION_TYPES: Record<ListKind["label"], string> = {
  Activities: "list:certs",
  Projects: "list:projects",
  Accounts: "list:accounts",
  Endorsements: "list:endorsements",
  Badges: "list:badges",
};

// The dialogs tell people what to fix. These only refuse what the dialogs
// wouldn't send; the SDK checks the records themselves.
const kind = l.enum(["Activities", "Projects", "Accounts", "Endorsements", "Badges"]);
const itemToList = l.discriminatedUnion("kind", [
  l.object({ kind: l.literal("Accounts"), target: did }),
  l.object({ kind: l.enum(["Activities", "Projects", "Endorsements", "Badges"]), target: atUri }),
]);
const CREATE = l.object({ repo: did, kind, title: text, description: text });
const CREATE_WITH_ITEM = l.object({ repo: did, item: itemToList, title: text });
const FIND_ITEM = l.object({ repo: did, item: itemToList });
const SET_ITEM = l.object({ repo: did, rkey: recordKey, item: itemToList, include: l.boolean() });
const LIST = l.object({ repo: did, rkey: recordKey });
const EDIT = l.object({ repo: did, rkey: recordKey, title: text, description: text });
const ADD_ITEMS = l.object({
  repo: did,
  rkey: recordKey,
  lines: l.array(text, { minLength: 1, maxLength: MAX_ADDED_LIST_ITEMS }),
});
const REMOVE_ITEMS = l.object({
  repo: did,
  rkey: recordKey,
  uris: l.array(atUri, { minLength: 1, maxLength: MAX_LIST_ITEMS }),
});
const DELETE_ENDORSEMENTS = l.object({
  repo: did,
  rkey: recordKey,
  items: l.array(l.object({ uri: atUri, subjectDid: l.optional(did) }), {
    minLength: 1,
    maxLength: MAX_DELETED_ENDORSEMENTS,
  }),
});

/** What to look for in lists, or put on one: an account by its DID, a record by its AT-URI. */
type ItemToList = { kind: ListKind["label"]; target: string };

type ListFailure = ActionFailure | "conflict";
type ListActionFailed = ActionFailed<ListFailure>;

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
  { ok: true; removed: number; indexed: boolean } | ListActionFailed;
type RemoveAndDeleteEndorsementsResult =
  { ok: true; removed: number; deleted: number; indexed: boolean } | ListActionFailed;
export type DeleteListResult = { ok: true; href: string; indexed: boolean } | ListActionFailed;

export type ListMembershipRow = {
  uri: AtUri;
  rkey: string;
  title: string;
  itemCount: number;
  included: boolean;
};

export type ListsForItemResult = { ok: true; lists: ListMembershipRow[] } | ListActionFailed;
export type ToggleListItemResult =
  { ok: true; included: boolean; indexed: boolean } | ListActionFailed;
export type CreateListWithItemResult =
  { ok: true; list: ListMembershipRow; indexed: boolean } | ListActionFailed;

function getListUri(repo: Did, rkey: string): AtUri {
  return `at://${repo}/${COLLECTION}/${rkey}`;
}

/** What went wrong while trying to `action` ("update the list"), for the toast. */
function getListMessages(action: string): Record<ListFailure, string> {
  return {
    "signed-out": `Your session has ended. Sign in again to ${action}.`,
    forbidden: `You don't have permission to ${action} for this account.`,
    conflict: "This list was changed somewhere else. Reload and try again.",
    invalid: `Couldn't ${action} with what was entered.`,
    unknown: "We couldn't confirm whether the change succeeded. Reload to check.",
    unavailable: `Couldn't ${action} right now. Please try again.`,
  };
}

/**
 * Runs `work` with `input` as `schema` describes it, for a user who may write
 * to its repository; or answers why they couldn't `action`.
 */
async function runListAction<Input extends { repo: l.DidString }, Result>(
  action: string,
  schema: l.Schema<Input>,
  input: unknown,
  work: (session: OAuthSession, input: Input) => Promise<Result | ListActionFailed>,
): Promise<Result | ListActionFailed> {
  const messages = getListMessages(action);
  const checked = parseInput(schema, input);
  if (!checked) return buildFailure("invalid", messages);
  try {
    const access = await authorizeWrite(checked.repo, "member");
    if (!access.ok) return buildFailure(access.reason, messages);
    return await work(access.session, checked);
  } catch (err) {
    return buildFailure(getEditFailure(err, action), messages);
  }
}

const trackListEvent = (
  event: "Create list" | "Edit list" | "Delete list",
  session: OAuthSession,
  repo: Did,
  props: Record<string, string> = {},
) =>
  trackServerEvent(event, {
    props: { ...props, scope: session.did === repo ? "personal" : "organization" },
  });

type StoredList = {
  repo: l.DidString;
  uri: AtUri;
  cid: string;
  type: string;
  itemUris: AtUri[];
};

/** List `rkey` as its repository has it now, or why it can't be changed: gone, or not of `type`. */
async function getListToEdit(
  session: OAuthSession,
  { repo, rkey }: { repo: l.DidString; rkey: string },
  type?: string,
) {
  const repository = await getReadRepository(session, repo);
  const record = await repository.getRecord(COLLECTION, rkey);
  if (!record) return buildInvalidFailure("This list no longer exists.");
  const { cid, value } = record;
  if (!isListType(value.type)) return buildInvalidFailure("This collection is not a list.");
  if (type && value.type !== type)
    return buildInvalidFailure("This list doesn't hold this type of item.");
  const list: StoredList = {
    repo,
    uri: getListUri(repo, rkey),
    cid,
    type: value.type,
    itemUris: getItemUris(value),
  };
  return { ok: true as const, list, repository };
}

/** Waits for the index to show list `uri` at `cid`, then expires it, the account's lists and its feed. */
const waitAndExpireList = (uri: AtUri, cid: string, repo: Did) =>
  waitAndExpire(
    async () => (await getIndexedList(uri))?.cid === cid,
    [tags.list(uri), tags.projects(repo), tags.feed(repo)],
  );

async function writeNewList(
  session: OAuthSession,
  repo: l.DidString,
  kind: ListKind["label"],
  details: { title: string; description?: string; items?: { uri: AtUri }[] },
) {
  const context = await getSdkContext(session);
  const writeOptions = getWriteOptions(session, repo);
  const newList: CollectionInput = { type: COLLECTION_TYPES[kind], ...details };
  const { uri, cid } = await createCollection(context, newList, writeOptions);
  const indexed = await waitAndExpireList(uri, cid, repo);
  await trackListEvent("Create list", session, repo, { kind });
  return { uri, rkey: getRkeyFromUri(uri), indexed };
}

async function addToList(session: OAuthSession, { uri, cid, repo }: StoredList, uris: AtUri[]) {
  const context = await getSdkContext(session);
  const writeOptions = getWriteOptions(session, repo);
  const { added, skipped, ...stored } = await addCollectionItems(
    context,
    { collection: { uri, cid }, items: uris.map((uri) => ({ uri })) },
    writeOptions,
  );
  const indexed = await waitAndExpireList(uri, stored.cid, repo);
  await trackListEvent("Edit list", session, repo, { action: "add_items" });
  return { added, skipped, indexed };
}

async function removeFromList(
  session: OAuthSession,
  { uri, cid, repo }: StoredList,
  uris: AtUri[],
) {
  const context = await getSdkContext(session);
  const writeOptions = getWriteOptions(session, repo);
  const { removed, ...stored } = await removeCollectionItems(
    context,
    { collection: { uri, cid }, items: uris.map((uri) => ({ uri })) },
    writeOptions,
  );
  if (removed === 0) return { removed, indexed: true };
  const indexed = await waitAndExpireList(uri, stored.cid, repo);
  await trackListEvent("Edit list", session, repo, { action: "remove_items" });
  return { removed, indexed };
}

/** Creates a new typed list (`org.hypercerts.collection`) using the Hypercerts SDK. */
export async function createList(
  repo: Did,
  details: { kind: ListKind["label"]; title: string; description: string },
): Promise<CreateListResult> {
  return runListAction(
    "create the list",
    CREATE,
    { repo, ...details },
    async (session, { repo, kind, title, description }) => {
      const { rkey, indexed } = await writeNewList(session, repo, kind, {
        title: title.trim(),
        description: description.trim() || undefined,
      });
      return { ok: true, href: `${getWorkspaceHref(repo)}/lists/${rkey}`, indexed };
    },
  );
}

/** Updates a list's title and description. */
export async function editList(
  repo: Did,
  rkey: string,
  details: { title: string; description: string },
): Promise<EditListResult> {
  return runListAction(
    "update the list",
    EDIT,
    { repo, rkey, ...details },
    async (session, input) => {
      const editable = await getListToEdit(session, input);
      if (!editable.ok) return editable;
      const { uri, cid, repo } = editable.list;

      const description = input.description.trim();
      const context = await getSdkContext(session);
      const writeOptions = getWriteOptions(session, repo);
      const changes: UpdateCollectionInput = {
        collection: { uri, cid },
        title: input.title.trim(),
        description: description || null,
        ...(!description && { shortDescription: null }),
      };
      const saved = await updateCollection(context, changes, writeOptions);
      const indexed = await waitAndExpireList(uri, saved.cid, repo);
      await trackListEvent("Edit list", session, repo);
      return { ok: true, indexed };
    },
  );
}

const MAX_LIST_ENDORSEMENTS_PER_MINUTE = 2 * MAX_ADDED_LIST_ITEMS;

/**
 * Adds what each of `lines` names (a username, DID, Certified link or AT-URI)
 * to a list. An account pasted into an endorsements list is endorsed first,
 * unless it already is.
 */
export async function addListItems(
  repo: Did,
  rkey: string,
  lines: string[],
): Promise<AddListItemsResult> {
  return runListAction("add items", ADD_ITEMS, { repo, rkey, lines }, async (session, input) => {
    const editable = await getListToEdit(session, input);
    if (!editable.ok) return editable;
    const { list, repository } = editable;

    const { uris, toEndorse, ...problems } = await resolveListLines(list.repo, list.type, [
      ...new Set(input.lines),
    ]);
    // Counted here only to refuse an overfull list before endorsing anyone.
    const fresh = new Set([...uris.filter((uri) => !list.itemUris.includes(uri)), ...toEndorse]);
    if (fresh.size === 0) {
      return { ok: true, added: 0, skipped: uris.length, ...problems, indexed: true };
    }
    if (list.itemUris.length + fresh.size > MAX_LIST_ITEMS) {
      return buildInvalidFailure(`A list can hold at most ${MAX_LIST_ITEMS} items.`);
    }

    if (toEndorse.length > 0) {
      const limit = `write:list-endorsement:${session.did}`;
      if (
        !(await consumeRateLimit(limit, MAX_LIST_ENDORSEMENTS_PER_MINUTE, {
          count: toEndorse.length,
        }))
      ) {
        return buildTooFastFailure();
      }
    }
    const endorsed = toEndorse.length > 0 ? await endorseAll(session, repository, toEndorse) : [];
    // Some endorsements were written, then one failed: reload to see which.
    if (endorsed.length < toEndorse.length)
      return buildFailure("unknown", getListMessages("add items"));
    try {
      const { added, skipped, indexed } = await addToList(session, list, [...uris, ...endorsed]);
      return { ok: true, added, skipped, ...problems, indexed };
    } catch (err) {
      if (endorsed.length === 0) throw err;
      logError("[write] adding new endorsements to a list failed", err, {
        endorsed: endorsed.length,
      });
      return buildFailure("unknown", getListMessages("add items"));
    }
  });
}

/** Removes selected item URIs from a list. */
export async function removeListItems(
  repo: Did,
  rkey: string,
  uris: AtUri[],
): Promise<RemoveListItemsResult> {
  return runListAction(
    "remove items",
    REMOVE_ITEMS,
    { repo, rkey, uris },
    async (session, input) => {
      const editable = await getListToEdit(session, input);
      if (!editable.ok) return editable;
      return { ok: true, ...(await removeFromList(session, editable.list, input.uris)) };
    },
  );
}

/**
 * Removes selected URIs from an endorsement list AND permanently deletes any
 * selected `app.certified.badge.award` records owned by `repo`.
 */
export async function removeAndDeleteEndorsements(
  repo: Did,
  rkey: string,
  items: Array<{ uri: AtUri; subjectDid?: Did }>,
): Promise<RemoveAndDeleteEndorsementsResult> {
  const action = "remove and delete items";
  return runListAction(
    action,
    DELETE_ENDORSEMENTS,
    { repo, rkey, items },
    async (session, input) => {
      const limit = `write:list-bulk-delete:${session.did}`;
      if (!(await consumeRateLimit(limit, MAX_BULK_DELETE_CALLS_PER_MINUTE))) {
        return buildTooFastFailure();
      }
      const editable = await getListToEdit(session, input, "list:endorsements");
      if (!editable.ok) return editable;
      const { list, repository } = editable;

      const uris = [...new Set(input.items.map((item) => item.uri))];
      const { removed, indexed } = await removeFromList(session, list, uris);

      const ownAwards = uris.filter(
        (uri) =>
          list.itemUris.includes(uri) &&
          getDidFromUri(uri) === list.repo &&
          getCollectionFromUri(uri) === AWARD_COLLECTION,
      );
      const badges: (AtUri | null)[] = [];
      try {
        const context = await getSdkContext(session);
        const writeOptions = getWriteOptions(session, list.repo);
        for (const uri of ownAwards) {
          const badge = await readAwardedBadgeUri(repository, getRkeyFromUri(uri));
          await deleteBadgeAward(context, { award: { uri } }, writeOptions);
          badges.push(badge);
        }
      } catch (err) {
        // The list was already changed: not a clean failure.
        if (removed === 0 && badges.length === 0) throw err;
        logError("[write] remove and delete endorsements partially failed", err, {
          removed,
          deleted: badges.length,
        });
        return buildFailure("unknown", getListMessages(action));
      }

      const lastAward = ownAwards.at(-1);
      if (lastAward) {
        const subjects = [...new Set(input.items.flatMap(({ subjectDid }) => subjectDid ?? []))];
        await waitAndExpire(
          async () => !(await isBadgeAwardIndexed(lastAward)),
          [
            ...getEndorsementTags(list.repo, subjects, badges),
            ...subjects.map((subject) => tags.badges(subject)),
            tags.explore(),
          ],
        );
      }
      return { ok: true, removed, deleted: badges.length, indexed };
    },
  );
}

/** Deletes a list record from `repo`. The items themselves are untouched. */
export async function deleteList(repo: Did, rkey: string): Promise<DeleteListResult> {
  return runListAction("delete the list", LIST, { repo, rkey }, async (session, { repo, rkey }) => {
    const repository = await getReadRepository(session, repo);
    const current = await repository.getRecord(COLLECTION, rkey);
    if (current && !isListType(current.value.type)) {
      return buildInvalidFailure("This collection is not a list.");
    }

    const uri = getListUri(repo, rkey);
    if (current) {
      const context = await getSdkContext(session);
      const writeOptions = getWriteOptions(session, repo);
      await deleteCollection(context, { collection: { uri } }, writeOptions);
    }
    const indexed = await waitAndExpire(
      async () => (await getIndexedList(uri)) === null,
      [tags.list(uri), tags.projects(repo), tags.feed(repo)],
    );
    if (current) await trackListEvent("Delete list", session, repo);
    return { ok: true, href: `${getWorkspaceHref(repo)}/lists`, indexed };
  });
}

/** Whether a list's `itemUri` is `item`: for an account, one of its profile records. */
const isItem = ({ kind, target }: ItemToList, itemUri: AtUri) =>
  kind === "Accounts" ? getDidFromUri(itemUri) === target : itemUri === target;

const NOT_LISTABLE = "This item couldn't be found, or doesn't belong in this list.";

/** Reads `repo`'s lists that can hold `item`, and whether each already does. */
export async function getListsForItem(repo: Did, item: ItemToList): Promise<ListsForItemResult> {
  return runListAction("load lists", FIND_ITEM, { repo, item }, async (_, { repo, item }) => {
    const lists = await getIndexedListsByType(repo, COLLECTION_TYPES[item.kind]);
    return {
      ok: true,
      lists: lists.map(({ uri, rkey, title, itemCount, itemUris }) => ({
        uri,
        rkey,
        title,
        itemCount,
        included: itemUris.some((itemUri) => isItem(item, itemUri)),
      })),
    };
  });
}

/** Puts `item` on list `rkey` of `repo` (`include`), or takes it off. */
export async function setListMembership(
  repo: Did,
  rkey: string,
  item: ItemToList,
  include: boolean,
): Promise<ToggleListItemResult> {
  return runListAction(
    "update the list",
    SET_ITEM,
    { repo, rkey, item, include },
    async (session, { item, include, ...input }) => {
      const editable = await getListToEdit(session, input, COLLECTION_TYPES[item.kind]);
      if (!editable.ok) return editable;
      const { list } = editable;
      if (!include) {
        const listed = list.itemUris.filter((itemUri) => isItem(item, itemUri));
        if (listed.length === 0) return { ok: true, included: false, indexed: true };
        const { indexed } = await removeFromList(session, list, listed);
        return { ok: true, included: false, indexed };
      }

      const [uri] = (await resolveListLines(list.repo, list.type, [item.target])).uris;
      if (!uri) return buildInvalidFailure(NOT_LISTABLE);
      if (list.itemUris.includes(uri)) return { ok: true, included: true, indexed: true };
      if (list.itemUris.length >= MAX_LIST_ITEMS) {
        return buildInvalidFailure(`A list can hold at most ${MAX_LIST_ITEMS} items.`);
      }
      const { indexed } = await addToList(session, list, [uri]);
      return { ok: true, included: true, indexed };
    },
  );
}

/** Creates a new list in `repo` with `item` on it, in one write. */
export async function createListWithItem(
  repo: Did,
  item: ItemToList,
  title: string,
): Promise<CreateListWithItemResult> {
  return runListAction(
    "create the list",
    CREATE_WITH_ITEM,
    { repo, item, title },
    async (session, { repo, item, ...input }) => {
      const title = input.title.trim();
      const type = COLLECTION_TYPES[item.kind];
      const [itemUri] = (await resolveListLines(repo, type, [item.target])).uris;
      if (!itemUri) return buildInvalidFailure(NOT_LISTABLE);

      const { uri, rkey, indexed } = await writeNewList(session, repo, item.kind, {
        title,
        items: [{ uri: itemUri }],
      });
      return { ok: true, list: { uri, rkey, title, itemCount: 1, included: true }, indexed };
    },
  );
}
