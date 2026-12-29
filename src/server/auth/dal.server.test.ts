import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", () => ({ cache: <T extends (...args: never[]) => unknown>(fn: T) => fn }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

const mocks = vi.hoisted(() => ({
  readAppSession: vi.fn(),
  getCurrentSessionId: vi.fn(),
  endAppSession: vi.fn(),
  endAccountSessions: vi.fn(),
  restore: vi.fn(),
  isExpectedSessionError: vi.fn(),
  revalidateTag: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  revalidateTag: (...args: unknown[]) => mocks.revalidateTag(...args),
}));
vi.mock("@atproto/oauth-client-node", () => ({
  isExpectedSessionError: (err: unknown) => mocks.isExpectedSessionError(err),
}));
vi.mock("./oauth-client", () => ({
  getOAuthClient: async () => ({ restore: (...args: unknown[]) => mocks.restore(...args) }),
}));
vi.mock("./session", () => ({
  readAppSession: () => mocks.readAppSession(),
  getCurrentSessionId: () => mocks.getCurrentSessionId(),
  endAppSession: (...args: unknown[]) => mocks.endAppSession(...args),
  endAccountSessions: (...args: unknown[]) => mocks.endAccountSessions(...args),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import {
  getOAuthSession,
  getOAuthSessionWithId,
  getUser,
  readOAuthSession,
  SessionUnavailableError,
} from "./dal";

const USER = "did:plc:user11111111111111111111";
const FAKE_SESSION = { did: USER };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readAppSession.mockResolvedValue({ did: USER });
  mocks.getCurrentSessionId.mockResolvedValue("session-hash-1");
  mocks.endAppSession.mockResolvedValue(undefined);
  mocks.endAccountSessions.mockResolvedValue(undefined);
  mocks.restore.mockResolvedValue(FAKE_SESSION);
  mocks.isExpectedSessionError.mockReturnValue(false);
});

describe("auth DAL", () => {
  it("returns user DID from app session or null when signed out", async () => {
    expect(await getUser()).toEqual({ did: USER });

    mocks.readAppSession.mockResolvedValueOnce(null);
    expect(await getUser()).toBeNull();
  });

  it("ends the current and every browser session of the account when OAuth is gone in getOAuthSession", async () => {
    // A session record holds only the DID. One left behind would work again
    // with the tokens of the account's next sign-in.
    mocks.restore.mockRejectedValueOnce(new Error("TokenRefreshError"));
    mocks.isExpectedSessionError.mockReturnValueOnce(true);

    expect(await getOAuthSession()).toBeNull();
    expect(mocks.endAccountSessions).toHaveBeenCalledWith(USER);
    expect(mocks.endAppSession).toHaveBeenCalledWith({ revokeIfLast: false });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("session", { expire: 0 });
  });

  it("returns expired without mutating any session in readOAuthSession when OAuth is gone", async () => {
    mocks.restore.mockRejectedValueOnce(new Error("TokenRefreshError"));
    mocks.isExpectedSessionError.mockReturnValueOnce(true);

    expect(await readOAuthSession()).toBe("expired");
    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.endAccountSessions).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("throws SessionUnavailableError on transient failures without signing the user out", async () => {
    mocks.restore.mockRejectedValueOnce(new Error("Valkey ECONNREFUSED"));
    await expect(getOAuthSession()).rejects.toBeInstanceOf(SessionUnavailableError);
    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.endAccountSessions).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledTimes(1);

    mocks.restore.mockRejectedValueOnce(new Error("Valkey ECONNREFUSED"));
    await expect(readOAuthSession()).rejects.toBeInstanceOf(SessionUnavailableError);
    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.endAccountSessions).not.toHaveBeenCalled();
  });

  it("returns OAuth session with browser sessionId, or null when the cookie id is absent", async () => {
    expect(await getOAuthSessionWithId()).toEqual({
      session: FAKE_SESSION,
      sessionId: "session-hash-1",
    });

    mocks.getCurrentSessionId.mockResolvedValueOnce(null);
    expect(await getOAuthSessionWithId()).toBeNull();
  });
});
