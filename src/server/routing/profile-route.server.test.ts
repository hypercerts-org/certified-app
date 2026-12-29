import type { ResolvingMetadata } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_ACCOUNTS } from "@/server/hypercerts/test-accounts";
import type { ActorDetail } from "@/server/hypercerts/views";

const mocks = vi.hoisted(() => ({
  getActor: vi.fn(),
  hasPublishedRecords: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getActor: mocks.getActor,
  hasPublishedRecords: mocks.hasPublishedRecords,
}));

const { indexableAccount, indexableRecord, profileTabMetadata } = await import("./profile-route");

const [testAccountDid] = [...TEST_ACCOUNTS];

/** An account on the network with nothing on Certified, as getActor gives any DID. */
const bare = {
  did: "did:plc:someone",
  handle: null,
  hasProfile: false,
  isOrganization: false,
  hasLocation: false,
  unlisted: false,
} as ActorDetail;

beforeEach(() => {
  mocks.getActor.mockReset();
  mocks.hasPublishedRecords.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("indexableAccount", () => {
  it("indexes accounts with a Certified profile, organization, or location without checking records", async () => {
    for (const own of [{ hasProfile: true }, { isOrganization: true }, { hasLocation: true }]) {
      expect(await indexableAccount({ ...bare, ...own })).toBe(true);
    }
    expect(mocks.hasPublishedRecords).not.toHaveBeenCalled();
  });

  it("indexes an account without a profile only when it published a record", async () => {
    mocks.hasPublishedRecords.mockResolvedValueOnce(true);
    expect(await indexableAccount(bare)).toBe(true);

    mocks.hasPublishedRecords.mockResolvedValueOnce(false);
    expect(await indexableAccount(bare)).toBe(false);
  });

  it("keeps the page indexed when the records check fails", async () => {
    mocks.hasPublishedRecords.mockRejectedValueOnce(new Error("timeout"));
    expect(await indexableAccount(bare)).toBe(true);
  });

  it("never indexes test accounts or unlisted organizations", async () => {
    expect(await indexableAccount({ ...bare, did: testAccountDid, hasProfile: true })).toBe(false);
    expect(await indexableAccount({ ...bare, isOrganization: true, unlisted: true })).toBe(false);
  });
});

describe("indexableRecord", () => {
  it("never indexes records by test accounts without calling the API", async () => {
    expect(await indexableRecord(testAccountDid)).toBe(false);
    expect(mocks.getActor).not.toHaveBeenCalled();
  });

  it("excludes unlisted organizations and indexes listed ones", async () => {
    mocks.getActor.mockResolvedValueOnce({ ...bare, isOrganization: true, unlisted: true });
    expect(await indexableRecord(bare.did)).toBe(false);

    mocks.getActor.mockResolvedValueOnce({ ...bare, isOrganization: true });
    expect(await indexableRecord(bare.did)).toBe(true);
  });

  it("keeps records indexed when the API fails", async () => {
    mocks.getActor.mockRejectedValueOnce(new Error("API down"));
    expect(await indexableRecord(bare.did)).toBe(true);
  });
});

describe("profileTabMetadata", () => {
  const params = Promise.resolve({ actor: "someone.example" });
  const parent = Promise.resolve({}) as unknown as ResolvingMetadata;
  const tab = (isEmpty: Parameters<typeof profileTabMetadata>[4]) =>
    profileTabMetadata(params, parent, "Badges", "/badges", isEmpty);
  const indexed = async (isEmpty: Parameters<typeof profileTabMetadata>[4]) =>
    (await tab(isEmpty)).robots === undefined;

  beforeEach(() => {
    mocks.getActor.mockResolvedValue({ ...bare, hasProfile: true });
  });

  it("indexes a tab with content at the profile's canonical address", async () => {
    const metadata = await tab(async () => false);
    expect(metadata.robots).toBeUndefined();
    expect(metadata.alternates?.canonical).toContain("/did:plc:someone/badges");
  });

  it("never indexes followers/following or an empty tab", async () => {
    expect(await indexed("never-index")).toBe(false);
    expect(await indexed(async () => true)).toBe(false);
  });

  it("keeps a tab indexed when its count fails", async () => {
    expect(await indexed(() => Promise.reject(new Error("timeout")))).toBe(true);
  });

  it("follows the account: a test account's tabs are never indexed", async () => {
    mocks.getActor.mockResolvedValue({
      ...bare,
      did: testAccountDid,
      hasProfile: true,
    });
    expect(await indexed(async () => false)).toBe(false);
  });
});
