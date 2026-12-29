// When a write depends on an index or PDS read, a failed read must stop it.
// Revocations with a known URI can proceed during an index outage.

import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AtUri, Did } from "@/lib/records/identifiers";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  isMember: vi.fn<(session: OAuthSession, repo: Did) => Promise<boolean>>(),
  canEdit: vi.fn<(session: OAuthSession, repo: Did) => Promise<boolean>>(),
  /** Every write the SDK is asked for, by its name. */
  sdkWrite: vi.fn<(name: string) => void>(),

  // Controllable pre-write index reads
  getIndexedEndorsement: vi.fn(),
  getIndexedEndorsements: vi.fn(),
  getIndexedFollow: vi.fn(),
  getIndexedEntityFollow: vi.fn(),
  getIndexedActorReaction: vi.fn(),

  // Controllable pre-write PDS reads
  getReadRepository: vi.fn(),
  getRecord: vi.fn(),
  findEndorsementDefinition: vi.fn(),
  readAwardedBadgeUri: vi.fn(),
  readOrganizationDetails: vi.fn(),
  readProfileDetails: vi.fn(),
}));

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
  sdkWrites("createAttachment", "deleteAttachment", "updateAttachment"),
);
vi.mock("@hypercerts-org/sdk/organization", sdkWrites("updateOrganization"));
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
  countInWindow: async () => 1,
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
}));
vi.mock("@/server/telemetry/log", () => ({ logError: vi.fn() }));
vi.mock("@/server/hypercerts/queries", () => ({
  isActivityIndexed: async () => true,
  isAttachmentIndexed: async () => true,
  isBadgeAwardIndexed: async () => true,
  getIndexedActivityCid: async () => "bafywritten",
  getIndexedActorReaction: (...args: unknown[]) => mocks.getIndexedActorReaction(...args),
  getIndexedAttachmentCid: async () => "bafywritten",
  getIndexedEndorsement: (...args: unknown[]) => mocks.getIndexedEndorsement(...args),
  getIndexedEndorsements: (...args: unknown[]) => mocks.getIndexedEndorsements(...args),
  getIndexedEntityFollow: (...args: unknown[]) => mocks.getIndexedEntityFollow(...args),
  getIndexedFollow: (...args: unknown[]) => mocks.getIndexedFollow(...args),
  getIndexedList: async () => ({ cid: "bafywritten" }),
  getIndexedOrganizationCid: async () => "bafywritten",
  getProjectsWith: async () => [],
}));
vi.mock("@/server/hypercerts/write/repo-reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/repo-reads")>()),
  readAwardedBadgeUri: (...args: unknown[]) => mocks.readAwardedBadgeUri(...args),
  findEndorsementDefinition: (...args: unknown[]) => mocks.findEndorsementDefinition(...args),
  readOrganizationDetails: (...args: unknown[]) => mocks.readOrganizationDetails(...args),
  readProfileDetails: (...args: unknown[]) => mocks.readProfileDetails(...args),
  getReadRepository: (...args: unknown[]) => mocks.getReadRepository(...args),
}));

import * as activity from "./activity";
import { deleteComment } from "./comment";
import * as endorsement from "./endorsement";
import * as follow from "./follow";
import * as list from "./list";
import * as profile from "./profile";
import * as reaction from "./reaction";
import * as update from "./update";

const USER = "did:plc:user11111111111111111111" as const;
const ORG = "did:plc:org222222222222222222222" as const;
const OTHER = "did:plc:other3333333333333333333" as const;
const SESSION = { did: USER } as unknown as OAuthSession;

const uriIn = (repo: Did, collection: string, rkey = "r1"): AtUri =>
  `at://${repo}/${collection}/${rkey}`;
const ACTIVITY_URI = uriIn(ORG, "org.hypercerts.claim.activity");
const SUBJECT_ACTIVITY = uriIn(OTHER, "org.hypercerts.claim.activity", "3k2a");
const SUBJECT_PROJECT = uriIn(OTHER, "org.hypercerts.collection", "p1");
const AWARD_URI = uriIn(ORG, "app.certified.badge.award");
const FOLLOW_URI = uriIn(ORG, "app.certified.graph.follow");
const ENTITY_FOLLOW_URI = uriIn(ORG, "app.certified.graph.entityFollow");
const LIKE_URI = uriIn(ORG, "app.certified.feed.like");
const REPOST_URI = uriIn(ORG, "app.certified.feed.repost");
const SAVED_LOCATION_URI = uriIn(ORG, "app.certified.location", "loc1");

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

const updateDraft: update.UpdateDraft = {
  title: "Spring",
  shortDescription: "",
  description: "",
  links: [],
  keptImages: [],
  newPhotos: [],
};

const STORED_RECORDS: Record<string, object> = {
  "org.hypercerts.claim.activity": { title: "Tree planting" },
  "org.hypercerts.collection": { type: "list:endorsements", items: [] },
  "org.hypercerts.context.attachment": { contentType: "update" },
};

const UPSTREAM_ERROR = new Error("Upstream index / PDS unavailable");

type FaultCase = {
  name: string;
  /** Sets up the pre-write read so the healthy control path performs a real write. */
  prepareHealthy?: () => void;
  /** Injects a rejected pre-write read. */
  injectFault: () => void;
  /** Executes the Server Action under test. */
  run: () => Promise<{ ok: boolean }>;
};

const FAULT_CASES: FaultCase[] = [
  {
    name: "endorse (index read fails)",
    injectFault: () => {
      mocks.getIndexedEndorsement.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.endorse({ repo: ORG, subject: OTHER }),
  },
  {
    name: "endorse (PDS endorsement definition read fails)",
    injectFault: () => {
      mocks.findEndorsementDefinition.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.endorse({ repo: ORG, subject: OTHER }),
  },
  {
    name: "endorseFromWorkspace (index read fails)",
    injectFault: () => {
      mocks.getIndexedEndorsement.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.endorseFromWorkspace(ORG, { target: OTHER }),
  },
  {
    name: "endorseFromWorkspace (PDS endorsement definition read fails)",
    injectFault: () => {
      mocks.findEndorsementDefinition.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.endorseFromWorkspace(ORG, { target: OTHER }),
  },
  {
    name: "unendorse with empty uris (index read fails)",
    prepareHealthy: () => {
      mocks.getIndexedEndorsements.mockResolvedValueOnce([{ uri: AWARD_URI, cid: "bafy1" }]);
    },
    injectFault: () => {
      mocks.getIndexedEndorsements.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.unendorse({ repo: ORG, subject: OTHER, uris: [] }),
  },
  {
    name: "revokeEndorsement (PDS badge URI read fails)",
    injectFault: () => {
      mocks.readAwardedBadgeUri.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => endorsement.revokeEndorsement(ORG, { awardUri: AWARD_URI, subjectDid: OTHER }),
  },
  {
    name: "follow account (index read fails)",
    injectFault: () => {
      mocks.getIndexedFollow.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => follow.follow({ repo: ORG, subject: OTHER }),
  },
  {
    name: "follow project (index read fails)",
    injectFault: () => {
      mocks.getIndexedEntityFollow.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => follow.follow({ repo: ORG, subject: SUBJECT_PROJECT }),
  },
  {
    name: "unfollow account with empty uris (index read fails)",
    prepareHealthy: () => {
      mocks.getIndexedFollow.mockResolvedValueOnce({ uri: FOLLOW_URI, cid: "bafy1" });
    },
    injectFault: () => {
      mocks.getIndexedFollow.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => follow.unfollow({ repo: ORG, subject: OTHER, uris: [] }),
  },
  {
    name: "unfollow project with empty uris (index read fails)",
    prepareHealthy: () => {
      mocks.getIndexedEntityFollow.mockResolvedValueOnce({ uri: ENTITY_FOLLOW_URI, cid: "bafy1" });
    },
    injectFault: () => {
      mocks.getIndexedEntityFollow.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => follow.unfollow({ repo: ORG, subject: SUBJECT_PROJECT, uris: [] }),
  },
  {
    name: "addReaction like (index read fails)",
    injectFault: () => {
      mocks.getIndexedActorReaction.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => reaction.addReaction({ kind: "like", repo: ORG, subject: SUBJECT_ACTIVITY }),
  },
  {
    name: "addReaction repost (index read fails)",
    injectFault: () => {
      mocks.getIndexedActorReaction.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => reaction.addReaction({ kind: "repost", repo: ORG, subject: SUBJECT_ACTIVITY }),
  },
  {
    name: "removeReaction like with empty uris (index read fails)",
    prepareHealthy: () => {
      mocks.getIndexedActorReaction.mockResolvedValueOnce({ uri: LIKE_URI, cid: "bafy1" });
    },
    injectFault: () => {
      mocks.getIndexedActorReaction.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      reaction.removeReaction({ kind: "like", repo: ORG, subject: SUBJECT_ACTIVITY, uris: [] }),
  },
  {
    name: "removeReaction repost with empty uris (index read fails)",
    prepareHealthy: () => {
      mocks.getIndexedActorReaction.mockResolvedValueOnce({ uri: REPOST_URI, cid: "bafy1" });
    },
    injectFault: () => {
      mocks.getIndexedActorReaction.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      reaction.removeReaction({ kind: "repost", repo: ORG, subject: SUBJECT_ACTIVITY, uris: [] }),
  },
  {
    name: "saveOrganizationFields with addLocation (PDS organization read fails)",
    injectFault: () => {
      mocks.readOrganizationDetails.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      profile.saveOrganizationFields({
        repo: ORG as never,
        expectedCid: "bafy1",
        patch: {
          addLocation: { kind: "saved", uri: SAVED_LOCATION_URI, name: "Berlin", point: null },
        },
      }),
  },
  {
    name: "saveOrganizationFields with removeLocationUri (PDS organization read fails)",
    injectFault: () => {
      mocks.readOrganizationDetails.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      profile.saveOrganizationFields({
        repo: ORG as never,
        expectedCid: "bafy1",
        patch: { removeLocationUri: SAVED_LOCATION_URI },
      }),
  },
  {
    name: "updateActivity (PDS record read fails)",
    injectFault: () => {
      mocks.getRecord.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      activity.updateActivity(ACTIVITY_URI, "bafy1", activityDraft, {
        description: false,
        workScope: false,
      }),
  },
  {
    name: "deleteComment (cannot verify the attachment is a comment)",
    prepareHealthy: () => {
      mocks.getRecord.mockResolvedValueOnce({ value: { contentType: "comment" } });
    },
    injectFault: () => {
      mocks.getRecord.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      deleteComment({
        commentUri: uriIn(ORG, "org.hypercerts.context.attachment"),
        subject: SUBJECT_ACTIVITY,
      }),
  },
  {
    name: "saveUpdate (PDS record read fails)",
    injectFault: () => {
      mocks.getRecord.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () =>
      update.saveUpdate({
        repo: ORG,
        rkey: "r1",
        expectedCid: "bafy1",
        subjectUri: SUBJECT_ACTIVITY,
        draft: updateDraft,
        keptDescription: false,
      }),
  },
  {
    name: "editList (PDS record read fails)",
    injectFault: () => {
      mocks.getRecord.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => list.editList(ORG, "r1", { title: "Partners", description: "" }),
  },
  {
    name: "deleteList (PDS record read fails)",
    injectFault: () => {
      mocks.getRecord.mockRejectedValueOnce(UPSTREAM_ERROR);
    },
    run: () => list.deleteList(ORG, "r1"),
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.isMember.mockResolvedValue(true);
  mocks.canEdit.mockResolvedValue(true);

  // Healthy default pre-write reads
  mocks.getIndexedEndorsement.mockResolvedValue(null);
  mocks.getIndexedEndorsements.mockResolvedValue([]);
  mocks.getIndexedFollow.mockResolvedValue(null);
  mocks.getIndexedEntityFollow.mockResolvedValue(null);
  mocks.getIndexedActorReaction.mockResolvedValue(null);
  mocks.findEndorsementDefinition.mockResolvedValue(null);
  mocks.readAwardedBadgeUri.mockResolvedValue(null);
  mocks.readOrganizationDetails.mockResolvedValue({ additionalLocationUris: [] });
  mocks.readProfileDetails.mockResolvedValue({});
  mocks.getRecord.mockImplementation(async (collection: string) => ({
    cid: "bafy1",
    value: STORED_RECORDS[collection],
  }));
  mocks.getReadRepository.mockImplementation(async (_session: OAuthSession, did: Did) => ({
    did,
    getRecord: (...args: unknown[]) => mocks.getRecord(...args),
  }));
});

describe("write fault-injection: pre-write reads fail closed", () => {
  it.each(FAULT_CASES)(
    "$name performs zero SDK writes and returns ok: false when pre-write read rejects",
    async ({ injectFault, run }) => {
      injectFault();
      const result = await run();
      expect(result.ok).toBe(false);
      expect(mocks.sdkWrite).not.toHaveBeenCalled();
    },
  );

  // Proves each fault-injection case exercises a real write path when healthy
  // rather than passing trivially because the action returned early.
  it.each(FAULT_CASES)(
    "$name succeeds and writes when pre-write reads are healthy",
    async ({ prepareHealthy, run }) => {
      prepareHealthy?.();
      const result = await run();
      expect(result.ok).toBe(true);
      expect(mocks.sdkWrite).toHaveBeenCalledTimes(1);
    },
  );
});
