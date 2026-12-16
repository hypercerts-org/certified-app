import { beforeEach, expect, it, vi } from "vitest";
import type { ActorDetail } from "@/lib/hypercerts/views";
import { indexableAccount } from "./profile-route";

const hasPublishedRecords = vi.fn();
vi.mock("@/lib/hypercerts/queries", () => ({
  getActor: vi.fn(),
  hasPublishedRecords: (did: string) => hasPublishedRecords(did),
}));
vi.mock("@/lib/identity", () => ({ checkHandle: vi.fn() }));

beforeEach(() => {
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
