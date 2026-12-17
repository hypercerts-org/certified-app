import type { ResolvingMetadata } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { indexableAccount, indexableRecord, profileTabMetadata } from "./profile-route";

const getActor = vi.fn();
const hasPublishedRecords = vi.fn();
vi.mock("@/lib/hypercerts/queries", () => ({
  getActor: (id: string) => getActor(id),
  hasPublishedRecords: (did: string) => hasPublishedRecords(did),
}));
vi.mock("@/lib/identity", () => ({ checkHandle: vi.fn() }));

beforeEach(() => {
  getActor.mockReset();
  hasPublishedRecords.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

/** An account on the network with nothing on Certified, as getActor gives any DID. */
const bare = {
  did: "did:plc:someone",
  handle: null,
  hasProfile: false,
  isOrganization: false,
  hasLocation: false,
  unlisted: false,
} as ActorDetail;

it("indexes accounts with a Certified profile, organization or location without asking for records", async () => {
  for (const own of [{ hasProfile: true }, { isOrganization: true }, { hasLocation: true }]) {
    expect(await indexableAccount({ ...bare, ...own })).toBe(true);
  }
  expect(hasPublishedRecords).not.toHaveBeenCalled();
});

it("indexes an account without a profile only when it published a record", async () => {
  hasPublishedRecords.mockResolvedValueOnce(true);
  expect(await indexableAccount(bare)).toBe(true);
  hasPublishedRecords.mockResolvedValueOnce(false);
  expect(await indexableAccount(bare)).toBe(false);
});

it("keeps the page indexed when the records check fails", async () => {
  hasPublishedRecords.mockRejectedValueOnce(new Error("timeout"));
  expect(await indexableAccount(bare)).toBe(true);
});

it("never indexes test accounts or unlisted organizations", async () => {
  const tester = { ...bare, did: "did:plc:mybak52h5b2aobvn6vvgvzep", hasProfile: true };
  expect(await indexableAccount(tester)).toBe(false);
  expect(await indexableAccount({ ...bare, isOrganization: true, unlisted: true })).toBe(false);
});

it("never indexes records by test accounts or unlisted organizations, and indexes them when the API fails", async () => {
  expect(await indexableRecord("did:plc:mybak52h5b2aobvn6vvgvzep")).toBe(false);
  expect(getActor).not.toHaveBeenCalled();
  getActor.mockResolvedValueOnce({ ...bare, isOrganization: true, unlisted: true });
  expect(await indexableRecord(bare.did)).toBe(false);
  getActor.mockResolvedValueOnce({ ...bare, isOrganization: true });
  expect(await indexableRecord(bare.did)).toBe(true);
  getActor.mockRejectedValueOnce(new Error("API down"));
  expect(await indexableRecord(bare.did)).toBe(true);
});

describe("profileTabMetadata", () => {
  const params = Promise.resolve({ actor: "someone.example" });
  const parent = Promise.resolve({}) as unknown as ResolvingMetadata;
  const tab = (isEmpty: Parameters<typeof profileTabMetadata>[4]) =>
    profileTabMetadata(params, parent, "Badges", "/badges", isEmpty);
  const indexed = async (isEmpty: Parameters<typeof profileTabMetadata>[4]) =>
    (await tab(isEmpty)).robots === undefined;

  beforeEach(() => getActor.mockResolvedValue({ ...bare, hasProfile: true }));

  it("indexes a tab with something in it, at the profile's address", async () => {
    const metadata = await tab(async () => false);
    expect(metadata.robots).toBeUndefined();
    expect(metadata.alternates?.canonical).toContain("/did:plc:someone/badges");
  });

  it("never indexes followers and following, nor an empty tab", async () => {
    expect(await indexed("never-index")).toBe(false);
    expect(await indexed(async () => true)).toBe(false);
  });

  it("keeps a tab indexed when its count fails", async () => {
    expect(await indexed(() => Promise.reject(new Error("timeout")))).toBe(true);
  });

  it("follows the account: a test account's tabs are never indexed", async () => {
    getActor.mockResolvedValue({
      ...bare,
      did: "did:plc:mybak52h5b2aobvn6vvgvzep",
      hasProfile: true,
    });
    expect(await indexed(async () => false)).toBe(false);
  });
});
