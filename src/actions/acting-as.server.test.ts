import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionUnavailableError } from "@/server/auth/dal";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getActingAs: vi.fn(),
  setActingAs: vi.fn(),
  getMemberships: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/auth/dal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/dal")>();
  return { ...actual, getUser: mocks.getUser };
});
vi.mock("@/server/auth/acting-as", () => ({ getActingAs: mocks.getActingAs }));
vi.mock("@/server/auth/session", () => ({ setActingAs: mocks.setActingAs }));
vi.mock("@/server/groups/memberships", () => ({ getMemberships: mocks.getMemberships }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { switchActingAs } = await import("./acting-as");

const USER_DID = "did:plc:user11111111111111111111";
const ORG_DID = "did:plc:org222222222222222222222";
const OTHER_ORG_DID = "did:plc:org333333333333333333333";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER_DID });
  mocks.getActingAs.mockResolvedValue(null);
  mocks.setActingAs.mockResolvedValue(undefined);
  mocks.getMemberships.mockResolvedValue([{ groupDid: ORG_DID, role: "admin" }]);
});

describe("switchActingAs", () => {
  it("rejects malformed or unsupported DIDs before checking session", async () => {
    expect(await switchActingAs("not-a-did")).toEqual({ ok: false });
    expect(
      await switchActingAs("did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"),
    ).toEqual({ ok: false });
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("refuses signed-out callers", async () => {
    mocks.getUser.mockResolvedValueOnce(null);

    expect(await switchActingAs(USER_DID)).toEqual({ ok: false });
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("clears the acting-as cookie when switching back to the user's own DID", async () => {
    mocks.getActingAs.mockResolvedValueOnce(ORG_DID);

    const result = await switchActingAs(USER_DID);

    expect(result).toEqual({ ok: true, previous: ORG_DID });
    expect(mocks.setActingAs).toHaveBeenCalledExactlyOnceWith(null);
    expect(mocks.getMemberships).not.toHaveBeenCalled();
  });

  it("sets the acting-as cookie when the user belongs to the target organization", async () => {
    const result = await switchActingAs(ORG_DID);

    expect(result).toEqual({ ok: true, previous: USER_DID });
    expect(mocks.setActingAs).toHaveBeenCalledExactlyOnceWith(ORG_DID);
  });

  it("refuses switching to an organization the user does not belong to", async () => {
    const result = await switchActingAs(OTHER_ORG_DID);

    expect(result).toEqual({ ok: false });
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("refuses switching when memberships are expired or null", async () => {
    mocks.getMemberships.mockResolvedValueOnce("expired");
    expect(await switchActingAs(ORG_DID)).toEqual({ ok: false });

    mocks.getMemberships.mockResolvedValueOnce(null);
    expect(await switchActingAs(ORG_DID)).toEqual({ ok: false });

    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });

  it("returns ok: false without logging on SessionUnavailableError", async () => {
    mocks.getUser.mockRejectedValueOnce(new SessionUnavailableError());

    expect(await switchActingAs(ORG_DID)).toEqual({ ok: false });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("logs and returns ok: false on unexpected failures", async () => {
    mocks.getMemberships.mockRejectedValueOnce(new Error("cgs timeout"));

    expect(await switchActingAs(ORG_DID)).toEqual({ ok: false });
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.setActingAs).not.toHaveBeenCalled();
  });
});
