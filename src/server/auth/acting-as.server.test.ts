import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({ cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  readActingAs: vi.fn(),
  getMemberships: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/auth/dal", () => ({ getUser: () => mocks.getUser() }));
vi.mock("@/server/auth/session", () => ({ readActingAs: () => mocks.readActingAs() }));
vi.mock("@/server/groups/memberships", () => ({ getMemberships: () => mocks.getMemberships() }));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import { getActingAs } from "./acting-as";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.readActingAs.mockResolvedValue(null);
  mocks.getMemberships.mockResolvedValue([{ groupDid: ORG, role: "admin" }]);
});

describe("getActingAs", () => {
  it("returns null when signed out without reading cookies or memberships", async () => {
    mocks.getUser.mockResolvedValueOnce(null);

    expect(await getActingAs()).toBeNull();
    expect(mocks.readActingAs).not.toHaveBeenCalled();
    expect(mocks.getMemberships).not.toHaveBeenCalled();
  });

  it("returns user.did without checking memberships when cookie is unset or equals user.did", async () => {
    expect(await getActingAs()).toBe(USER);

    mocks.readActingAs.mockResolvedValueOnce(USER);
    expect(await getActingAs()).toBe(USER);
    expect(mocks.getMemberships).not.toHaveBeenCalled();
  });

  it("returns the stored organization DID while the user belongs to it, else falls back to user.did", async () => {
    mocks.readActingAs.mockResolvedValueOnce(ORG);
    expect(await getActingAs()).toBe(ORG);

    mocks.readActingAs.mockResolvedValueOnce(ORG);
    mocks.getMemberships.mockResolvedValueOnce([]);
    expect(await getActingAs()).toBe(USER);

    mocks.readActingAs.mockResolvedValueOnce(ORG);
    mocks.getMemberships.mockResolvedValueOnce("expired");
    expect(await getActingAs()).toBe(USER);
  });

  it("logs and falls back to user.did when membership lookup fails", async () => {
    mocks.readActingAs.mockResolvedValueOnce(ORG);
    mocks.getMemberships.mockRejectedValueOnce(new Error("valkey down"));

    expect(await getActingAs()).toBe(USER);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});
