// Who may write records: every action in this folder that writes to a
// repository, refusing whoever may not, or writes too fast. Refusing is one
// line in each action (`if (!access.ok) return …`), and nothing else notices
// when it is missing.

import type { OAuthSession } from "@atproto/oauth-client-node";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(session: OAuthSession, repo: Did) => Promise<boolean>>(),
  canEdit: vi.fn<(session: OAuthSession, repo: Did) => Promise<boolean>>(),
  countInWindow: vi.fn<(name: string, seconds: number, count: number) => Promise<number>>(),
  /** Every write the SDK is asked for, by its name. */
  sdkWrite: vi.fn<(name: string) => void>(),
}));

/** `names` of an SDK module, each recording that it was called and answering what any write does. */
const sdkWrites = vi.hoisted(
  () =>
    (...names: string[]) =>
    async (importOriginal: () => Promise<object>) => ({
      ...(await importOriginal()),
      ...Object.fromEntries(
        names.map((name) => [
          name,
          async () => {
            mocks.sdkWrite(name);
            const uri = "at://did:plc:org222222222222222222222/app.certified.written/w1" as const;
            return {
              uri,
              cid: "bafywritten",
              ref: "bafkreiwritten",
              definition: { uri },
              added: 1,
              skipped: 0,
              removed: 1,
            };
          },
        ]),
      ),
    }),
);

vi.mock("@hypercerts-org/sdk/activity", sdkWrites("updateActivity", "deleteActivity"));
vi.mock("@hypercerts-org/sdk/actor", sdkWrites("updateProfile"));
vi.mock(
  "@hypercerts-org/sdk/badge",
  sdkWrites("awardBadge", "createBadgeDefinition", "deleteBadgeAward", "respondToBadgeAward"),
);
vi.mock("@hypercerts-org/sdk/blob", sdkWrites("uploadBlob"));
vi.mock(
  "@hypercerts-org/sdk/collection",
  sdkWrites(
    "addCollectionItems",
    "createCollection",
    "deleteCollection",
    "removeCollectionItems",
    "updateCollection",
  ),
);
vi.mock(
  "@hypercerts-org/sdk/context",
  sdkWrites("createAttachment", "deleteAttachment", "deleteEvaluation", "updateAttachment"),
);
vi.mock("@hypercerts-org/sdk/organization", sdkWrites("updateOrganization"));
vi.mock(
  "@hypercerts-org/sdk/project",
  sdkWrites("createProject", "deleteProject", "updateProject"),
);
vi.mock(
  "@hypercerts-org/sdk/social",
  sdkWrites(
    "followAccount",
    "followEntity",
    "like",
    "repost",
    "unfollowAccount",
    "unfollowEntity",
    "unlike",
    "unrepost",
  ),
);

vi.mock("next/cache", () => ({ updateTag: vi.fn() }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/groups/cgs-members")>()),
  isMember: (session: OAuthSession, repo: Did) => mocks.isMember(session, repo),
  canEdit: (session: OAuthSession, repo: Did) => mocks.canEdit(session, repo),
}));
vi.mock("@/server/valkey", () => ({
  countInWindow: (name: string, seconds: number, count: number) =>
    mocks.countInWindow(name, seconds, count),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: async () => ({}),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  fetchLatestCommit: async () => "bafycommit",
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: async () => true }));
vi.mock("@/server/hypercerts/write/resolve-target", () => ({
  resolveAccountDid: async (entry: string) => entry,
  resolveAwardSubject: async (did: Did) => ({ did }),
}));
vi.mock("@/server/hypercerts/write/list-lines", () => ({
  resolveListLines: async (_repo: string, _type: string, uris: AtUri[]) => ({
    uris,
    toEndorse: [],
    unresolved: [],
    wrongKind: [],
  }),
}));
vi.mock("@/server/external/identity", () => ({
  getDid: async () => null,
  getHandle: async () => null,
  fetchPublicUrl: vi.fn(),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@/server/hypercerts/queries", () => ({
  getActorCards: async () => [],
  getIndexedActorReaction: async () => null,
  getIndexedEndorsement: async () => null,
  getIndexedEndorsements: async () => [],
  getIndexedEntityFollow: async () => null,
  getIndexedFollow: async () => null,
  getIndexedListsByType: async () => [],
  getProjectsWith: async () => [],
}));
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => {
  const stored: Record<string, object> = {
    "org.hypercerts.claim.activity": { title: "Tree planting" },
    "org.hypercerts.collection": { type: "list:endorsements", items: [] },
    "org.hypercerts.context.attachment": { contentType: "comment" },
  };
  return {
    ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
    readAwardedBadgeUri: async () => null,
    findEndorsementDefinition: async () => null,
    readOrganizationDetails: async () => ({ additionalLocationUris: [] }),
    readProfileDetails: async () => ({}),
    getReadRepository: async (_session: OAuthSession, did: Did) => ({
      did,
      getRecord: async (collection: string) => ({ cid: "bafy1", value: stored[collection] }),
    }),
  };
});

import { buildTooFastFailure } from "@/server/hypercerts/write/write-messages";
import * as activity from "./activity";
import * as badge from "./badge";
import * as comment from "./comment";
import * as documentImage from "./document-image";
import * as endorsement from "./endorsement";
import * as evaluation from "./evaluation";
import * as follow from "./follow";
import * as list from "./list";
import * as profile from "./profile";
import * as project from "./project";
import * as reaction from "./reaction";
import * as update from "./update";

const USER = "did:plc:user11111111111111111111" as const;
const ORG = "did:plc:org222222222222222222222" as const;
const OTHER = "did:plc:other3333333333333333333" as const;
const SESSION = { did: USER } as unknown as OAuthSession;
const SUBJECT = `at://${OTHER}/org.hypercerts.claim.activity/3k2a` as const;

type Action = {
  /** Who may do it to an organization: any member, or only its admins and owners. */
  needs: "member" | "editor";
  /** Calls it with valid input, for repository `repo`. */
  run: (repo: Did) => Promise<{ ok: boolean }>;
  /** It answers from the index, so allowing it writes nothing. */
  onlyReads?: true;
};

const uriIn = (repo: Did, collection: string): AtUri => `at://${repo}/${collection}/r1`;
const attachment = (repo: Did) => uriIn(repo, "org.hypercerts.context.attachment");
const award = (repo: Did) => uriIn(repo, "app.certified.badge.award");
const item = { kind: "Endorsements" as const, target: award(OTHER) };

const activityDraft: activity.ActivityDraft = {
  title: "Tree planting",
  shortDescription: "",
  description: "",
  startDate: "",
  endDate: "",
  workScope: "",
  contributors: [],
  image: null,
  location: null,
};
const projectDraft: project.ProjectDraft = {
  title: "Forest",
  shortDescription: "",
  description: "",
  avatar: null,
  banner: null,
  location: null,
};
const updateDraft: update.UpdateDraft = {
  title: "Spring",
  shortDescription: "",
  description: "",
  links: [],
  keptImages: [],
  newPhotos: [],
};

const ACTIONS: Record<string, Action> = {
  updateActivity: {
    needs: "editor",
    run: (repo) =>
      activity.updateActivity(
        uriIn(repo, "org.hypercerts.claim.activity"),
        "bafy1",
        activityDraft,
        {
          description: false,
          workScope: false,
        },
      ),
  },
  deleteActivity: {
    needs: "editor",
    run: (repo) => activity.deleteActivity(uriIn(repo, "org.hypercerts.claim.activity")),
  },
  respondToBadge: {
    needs: "member",
    run: (repo) => badge.respondToBadge(repo, { awardUri: award(OTHER), response: "accepted" }),
  },
  createBadge: {
    needs: "member",
    run: (repo) =>
      badge.createBadge(repo, {
        title: "Steward",
        badgeType: "verification",
        description: "",
        icon: null,
        allowedIssuers: null,
      }),
  },
  awardBadgeToSubjects: {
    needs: "member",
    run: (repo) =>
      badge.awardBadgeToSubjects(repo, {
        definitionUri: uriIn(OTHER, "app.certified.badge.definition"),
        subjects: [OTHER],
        note: "",
        url: "",
        validUntil: "",
      }),
  },
  postComment: {
    needs: "member",
    run: (repo) => comment.postComment({ repo, subject: SUBJECT, text: "Nice work" }),
  },
  deleteComment: {
    needs: "member",
    run: (repo) => comment.deleteComment({ commentUri: attachment(repo), subject: SUBJECT }),
  },
  endorse: {
    needs: "member",
    run: (repo) => endorsement.endorse({ repo, subject: OTHER }),
  },
  unendorse: {
    needs: "member",
    run: (repo) => endorsement.unendorse({ repo, subject: OTHER, uris: [award(repo)] }),
  },
  endorseFromWorkspace: {
    needs: "member",
    run: (repo) => endorsement.endorseFromWorkspace(repo, { target: OTHER }),
  },
  revokeEndorsement: {
    needs: "member",
    run: (repo) =>
      endorsement.revokeEndorsement(repo, { awardUri: award(repo), subjectDid: OTHER }),
  },
  deleteEvaluation: {
    needs: "editor",
    run: (repo) =>
      evaluation.deleteEvaluation({ uri: uriIn(repo, "org.hypercerts.context.evaluation") }),
  },
  follow: {
    needs: "member",
    run: (repo) => follow.follow({ repo, subject: OTHER }),
  },
  unfollow: {
    needs: "member",
    run: (repo) =>
      follow.unfollow({
        repo,
        subject: OTHER,
        uris: [uriIn(repo, "app.certified.graph.follow")],
      }),
  },
  createList: {
    needs: "member",
    run: (repo) => list.createList(repo, { kind: "Accounts", title: "Partners", description: "" }),
  },
  editList: {
    needs: "member",
    run: (repo) => list.editList(repo, "r1", { title: "Partners", description: "" }),
  },
  addListItems: {
    needs: "member",
    run: (repo) => list.addListItems(repo, "r1", [award(OTHER)]),
  },
  removeListItems: {
    needs: "member",
    run: (repo) => list.removeListItems(repo, "r1", [award(OTHER)]),
  },
  removeAndDeleteEndorsements: {
    needs: "member",
    run: (repo) => list.removeAndDeleteEndorsements(repo, "r1", [{ uri: award(OTHER) }]),
  },
  deleteList: {
    needs: "member",
    run: (repo) => list.deleteList(repo, "r1"),
  },
  getListsForItem: {
    needs: "member",
    onlyReads: true,
    run: (repo) => list.getListsForItem(repo, item),
  },
  setListMembership: {
    needs: "member",
    run: (repo) => list.setListMembership(repo, "r1", item, true),
  },
  createListWithItem: {
    needs: "member",
    run: (repo) => list.createListWithItem(repo, item, "Partners"),
  },
  saveProfileFields: {
    needs: "editor",
    run: (repo) =>
      profile.saveProfileFields({
        repo: repo as never,
        expectedCid: "bafy1",
        patch: { displayName: "Alice" },
      }),
  },
  saveOrganizationFields: {
    needs: "editor",
    run: (repo) =>
      profile.saveOrganizationFields({
        repo: repo as never,
        expectedCid: "bafy1",
        patch: { legalName: "Forest Ltd" },
      }),
  },
  publishProject: {
    needs: "member",
    run: (repo) => project.publishProject(repo, projectDraft),
  },
  updateProject: {
    needs: "editor",
    run: (repo) =>
      project.updateProject(uriIn(repo, "org.hypercerts.collection"), "bafy1", projectDraft, false),
  },
  uploadDocumentImage: {
    needs: "member",
    run: (repo) => documentImage.uploadDocumentImage(repo, new File(["picture"], "a.png")),
  },
  deleteProject: {
    needs: "editor",
    run: (repo) => project.deleteProject(uriIn(repo, "org.hypercerts.collection")),
  },
  addReaction: {
    needs: "member",
    run: (repo) => reaction.addReaction({ kind: "like", repo, subject: SUBJECT }),
  },
  removeReaction: {
    needs: "member",
    run: (repo) =>
      reaction.removeReaction({
        kind: "like",
        repo,
        subject: SUBJECT,
        uris: [uriIn(repo, "app.certified.feed.like")],
      }),
  },
  publishUpdate: {
    needs: "member",
    run: (repo) => update.publishUpdate({ repo, subjectUri: SUBJECT, draft: updateDraft }),
  },
  saveUpdate: {
    needs: "editor",
    run: (repo) =>
      update.saveUpdate({
        repo,
        rkey: "r1",
        expectedCid: "bafy1",
        subjectUri: SUBJECT,
        draft: updateDraft,
        keptDescription: false,
      }),
  },
  deleteUpdate: {
    needs: "editor",
    run: (repo) => update.deleteUpdate({ repo, rkey: "r1", subjectUri: SUBJECT }),
  },
};

const actions = Object.entries(ACTIONS).map(([name, action]) => ({ name, ...action }));

/** The user is ORG's member, editor or neither, and nothing in any other organization. */
function actAs(role: "outsider" | "member" | "editor") {
  mocks.isMember.mockImplementation(async (_, repo) => repo === ORG && role !== "outsider");
  mocks.canEdit.mockImplementation(async (_, repo) => repo === ORG && role === "editor");
}

/** Checks that `action`, for ORG, answers `reason` and writes nothing. */
async function expectRefused(action: Action, reason: "signed-out" | "forbidden") {
  expect(await action.run(ORG)).toMatchObject({ ok: false, reason });
  expect(mocks.sdkWrite).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.countInWindow.mockResolvedValue(1);
});

describe("who may write records", () => {
  it("covers every action these modules export", () => {
    const exported = [
      activity,
      badge,
      comment,
      documentImage,
      endorsement,
      evaluation,
      follow,
      list,
      profile,
      project,
      reaction,
      update,
    ].flatMap((module) => Object.keys(module));
    expect(Object.keys(ACTIONS).sort()).toEqual(exported.sort());
  });

  it.each(actions)("$name refuses malformed input before reading the session", async ({ run }) => {
    expect(await run(buildMalformed("alice.example"))).toMatchObject({ ok: false });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
  });

  it.each(actions)("$name writes nothing when signed out", async (action) => {
    mocks.getOAuthSession.mockResolvedValue(null);
    actAs("editor");
    await expectRefused(action, "signed-out");
  });

  it.each(actions)("$name writes nothing to an organization the user isn't in", async (action) => {
    actAs("outsider");
    await expectRefused(action, "forbidden");
  });

  it.each(actions.filter(({ needs }) => needs === "editor"))(
    "$name writes nothing for a member who isn't an editor",
    async (action) => {
      actAs("member");
      await expectRefused(action, "forbidden");
    },
  );

  it.each(actions)("$name writes nothing past 120 writes a minute", async ({ run }) => {
    actAs("editor");
    mocks.countInWindow.mockResolvedValue(121);
    expect(await run(ORG)).toEqual(buildTooFastFailure());
    expect(mocks.countInWindow).toHaveBeenCalledExactlyOnceWith(`write:${USER}`, 60, 1);
    expect(mocks.sdkWrite).not.toHaveBeenCalled();
  });

  // Without this, the refusals above would pass for an action that never writes.
  it.each(actions)(
    "$name works for an organization's $needs",
    async ({ needs, run, onlyReads }) => {
      actAs(needs);
      expect(await run(ORG)).toMatchObject({ ok: true });
      expect(mocks.sdkWrite).toHaveBeenCalledTimes(onlyReads ? 0 : 1);
    },
  );
});
