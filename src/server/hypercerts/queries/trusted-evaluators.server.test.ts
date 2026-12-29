import { beforeEach, describe, expect, it, vi } from "vitest";
import { tags } from "@/server/hypercerts/cache";

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  getList: vi.fn(),
  getActorCards: vi.fn(),
  readPublicRecord: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife, cacheTag: mocks.cacheTag }));
vi.mock("./lists", () => ({ getList: mocks.getList }));
vi.mock("./actors", () => ({ getActorCards: mocks.getActorCards }));
vi.mock("../write/repo-reads", () => ({ readPublicRecord: mocks.readPublicRecord }));

import {
  getTrustedEvaluatorDids,
  getTrustedEvaluators,
  readTrustedEvaluatorDidsFromPds,
  TRUSTED_EVALUATORS_URI,
} from "./trusted-evaluators";

const AUTHOR = "did:plc:author222222222222222222";
const EVALUATOR = "did:plc:eval4444444444444444444444";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getTrustedEvaluators", () => {
  it("resolves deduplicated evaluator DIDs from the curated accounts list", async () => {
    mocks.getList.mockResolvedValueOnce({
      itemUris: [
        `at://${EVALUATOR}/app.certified.actor.profile/self`,
        `at://${EVALUATOR}/app.certified.actor.profile/self`,
        `at://${AUTHOR}/app.bsky.actor.profile/self`,
      ],
    });
    mocks.getActorCards.mockResolvedValueOnce([
      {
        did: EVALUATOR,
        displayName: "Evaluator",
        handle: null,
        description: null,
        avatarUrl: null,
        isOrganization: true,
      },
      {
        did: AUTHOR,
        displayName: "Author",
        handle: null,
        description: null,
        avatarUrl: null,
        isOrganization: false,
      },
    ]);

    const evaluators = await getTrustedEvaluators();
    expect(mocks.getActorCards).toHaveBeenCalledWith([EVALUATOR, AUTHOR]);
    expect(mocks.readPublicRecord).not.toHaveBeenCalled();
    expect(evaluators).toHaveLength(2);
  });

  it("falls back to the owner's PDS when the curated list is missing from the indexer", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce({
      uri: TRUSTED_EVALUATORS_URI,
      cid: "bafypds",
      value: {
        $type: "org.hypercerts.collection",
        type: "list:accounts",
        title: "Trusted evaluators",
        items: [
          { itemIdentifier: { uri: `at://${EVALUATOR}/app.certified.actor.profile/self` } },
          { itemIdentifier: { uri: `at://${EVALUATOR}/app.certified.actor.profile/self` } },
          { itemIdentifier: { uri: `at://${AUTHOR}/app.bsky.actor.profile/self` } },
          { itemIdentifier: { uri: "at://not-a-did/app.certified.actor.profile/self" } },
        ],
      },
    });

    const dids = await getTrustedEvaluatorDids();
    expect(mocks.readPublicRecord).toHaveBeenCalledWith(TRUSTED_EVALUATORS_URI, undefined);
    expect(dids).toEqual([EVALUATOR, AUTHOR]);
    expect(mocks.cacheTag).toHaveBeenCalledWith(tags.list(TRUSTED_EVALUATORS_URI));
    expect(mocks.cacheLife).toHaveBeenCalledExactlyOnceWith("public");
  });

  it("downgrades cache life to seconds on an empty PDS result so both feed scope and filter cards retry promptly", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce(null);

    expect(await getTrustedEvaluators()).toEqual([]);
    expect(mocks.getActorCards).not.toHaveBeenCalled();
    expect(mocks.cacheLife.mock.calls).toEqual([["seconds"], ["seconds"]]);
  });

  it("asks for a strict read when the caller must know that the PDS failed", async () => {
    mocks.readPublicRecord.mockResolvedValueOnce(null);
    await readTrustedEvaluatorDidsFromPds({ strict: true });
    expect(mocks.readPublicRecord).toHaveBeenCalledWith(TRUSTED_EVALUATORS_URI, { strict: true });
  });

  it("ignores non-account-list records on PDS fallback", async () => {
    mocks.getList.mockResolvedValueOnce(null);
    mocks.readPublicRecord.mockResolvedValueOnce({
      uri: TRUSTED_EVALUATORS_URI,
      cid: "bafyother",
      value: {
        $type: "org.hypercerts.collection",
        type: "project",
        items: [{ itemIdentifier: { uri: `at://${EVALUATOR}/org.hypercerts.claim.activity/a1` } }],
      },
    });

    expect(await getTrustedEvaluatorDids()).toEqual([]);
  });
});
