import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  endAllElevatedSessions: vi.fn(),
  store: vi.fn(),
  revoke: vi.fn(),
  forgetMemberships: vi.fn(),
  updateTag: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
  }),
}));
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/groups/cgs-members", () => ({ forgetMemberships: mocks.forgetMemberships }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));
vi.mock("./config", () => ({
  oauthMode: () => "loopback",
  cookieOptions: (name: string) => ({ name, options: { path: "/" } }),
}));
vi.mock("./elevated-session", () => ({
  endAllElevatedSessions: mocks.endAllElevatedSessions,
}));
vi.mock("./oauth-client", () => ({
  getOAuthClient: async () => ({ revoke: mocks.revoke }),
}));
vi.mock("@/server/valkey", () => ({
  store: mocks.store,
  storeKey: (name: string) => `certified:${name}`,
}));

const { endAppSession } = await import("./session");
const { signOut } = await import("@/actions/auth");

const RAW_TOKEN = "raw-session-token-123";
const SESSION_ID = createHash("sha256").update(RAW_TOKEN).digest("hex");
const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";

describe("endAppSession and signOut elevated-session cleanup (F33)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    mocks.endAllElevatedSessions.mockResolvedValue(undefined);
    mocks.forgetMemberships.mockResolvedValue(undefined);
    mocks.revoke.mockResolvedValue(undefined);
  });

  it("clears cookies, revokes all elevated sessions for this browser, and forgets memberships on signOut", async () => {
    const fakeRedis = {
      get: vi.fn(async () => JSON.stringify({ did: ALICE, createdAt: 1 })),
      del: vi.fn(async () => 1),
      sRem: vi.fn(async () => 1),
      sMembers: vi.fn(async () => []),
      sCard: vi.fn(async () => 0),
      exists: vi.fn(async () => 0),
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );

    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_session",
      "",
      expect.objectContaining({ maxAge: 0 }),
    );
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_acting_as",
      "",
      expect.objectContaining({ maxAge: 0 }),
    );
    expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(SESSION_ID);
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(ALICE);
    expect(mocks.revoke).toHaveBeenCalledWith(ALICE);
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
  });

  it("still clears browser cookies and redirects when Valkey is unavailable during signOut", async () => {
    mocks.store.mockRejectedValue(new Error("Valkey down"));

    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_session",
      "",
      expect.objectContaining({ maxAge: 0 }),
    );
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_acting_as",
      "",
      expect.objectContaining({ maxAge: 0 }),
    );
    expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(SESSION_ID);
  });

  it("returns the ended session from endAppSession even when revokeIfLast is false", async () => {
    const fakeRedis = {
      get: vi.fn(async () => JSON.stringify({ did: ALICE, createdAt: 1 })),
      del: vi.fn(async () => 1),
      sRem: vi.fn(async () => 1),
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );

    const ended = await endAppSession({ revokeIfLast: false });
    expect(ended).toEqual({ did: ALICE, createdAt: 1 });
    expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(SESSION_ID);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
});
