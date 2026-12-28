import { createHash } from "node:crypto";
import type { NodeSavedSession } from "@atproto/oauth-client-node";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  endAllElevatedSessions: vi.fn(),
  store: vi.fn(),
  revoke: vi.fn(),
  restore: vi.fn(),
  isExpectedSessionError: vi.fn(),
  serverRevoke: vi.fn(),
  tokensGet: vi.fn(),
  tokensSet: vi.fn(),
  StoreUnavailableError: class StoreUnavailableError extends Error {},
  LockTimeoutError: class LockTimeoutError extends Error {},
  forgetMemberships: vi.fn(),
  updateTag: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  logError: vi.fn(),
}));

vi.mock("@atproto/oauth-client-node", () => ({
  isExpectedSessionError: mocks.isExpectedSessionError,
}));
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
vi.mock("./lock", () => ({ LockTimeoutError: mocks.LockTimeoutError }));
vi.mock("./oauth-client", () => ({
  getOAuthClient: async () => ({ revoke: mocks.revoke, restore: mocks.restore }),
}));
vi.mock("./stores", () => ({
  sessionStore: { get: mocks.tokensGet, set: mocks.tokensSet },
}));
vi.mock("@/server/valkey", () => ({
  store: mocks.store,
  storeKey: (name: string) => `certified:${name}`,
  StoreUnavailableError: mocks.StoreUnavailableError,
}));

import { signOut } from "@/actions/auth";
import { endAccountSessions, endAppSession, replaceOAuthSession } from "./session";

const RAW_TOKEN = "raw-session-token-123";
const SESSION_ID = createHash("sha256").update(RAW_TOKEN).digest("hex");
const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";

/** In-memory Valkey backing account session sets and individual session records. */
function installSessionStore(sessionIds: string[], activeIds = sessionIds) {
  const records = new Map<string, string>(
    activeIds.map((id) => [
      `certified:session:${id}`,
      JSON.stringify({ did: ALICE, createdAt: FIXED_NOW_ISO }),
    ]),
  );
  const listed = new Set(sessionIds);
  const fakeRedis = {
    get: async (key: string) => records.get(key) ?? null,
    exists: async (key: string) => (records.has(key) ? 1 : 0),
    del: async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      let removed = 0;
      for (const key of list) {
        if (records.delete(key)) removed++;
      }
      return removed;
    },
    sMembers: async () => [...listed],
    sCard: async () => listed.size,
    sRem: async (_account: string, ids: string | string[]) => {
      const list = Array.isArray(ids) ? ids : [ids];
      let removed = 0;
      for (const id of list) {
        if (listed.delete(id)) removed++;
      }
      return removed;
    },
  };
  mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
    op(fakeRedis),
  );
  return { records, listed };
}

describe("endAppSession and signOut cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    mocks.endAllElevatedSessions.mockResolvedValue(undefined);
    mocks.forgetMemberships.mockResolvedValue(undefined);
    mocks.revoke.mockResolvedValue(undefined);
  });

  it("clears cookies, revokes elevated sessions, forgets memberships, and revokes OAuth on last-browser signOut", async () => {
    installSessionStore([SESSION_ID]);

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

  it("keeps OAuth tokens intact when another live browser remains signed in during signOut", async () => {
    const state = installSessionStore(
      [SESSION_ID, "other-live-browser", "expired-browser"],
      [SESSION_ID, "other-live-browser"],
    );

    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.revoke).not.toHaveBeenCalled();
    expect([...state.listed]).toEqual(["other-live-browser"]);
  });

  it("still clears browser cookies, ends elevated sessions, and redirects when Valkey is down during signOut", async () => {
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
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
  });

  it("returns the ended session from endAppSession without revoking OAuth when revokeIfLast is false", async () => {
    installSessionStore([SESSION_ID]);

    const ended = await endAppSession({ revokeIfLast: false });
    expect(ended).toEqual({ did: ALICE, createdAt: FIXED_NOW_ISO });
    expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(SESSION_ID);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
});

describe("account session lifecycle and zero-downtime OAuth replacement", () => {
  const STALE = ["session-on-a-lost-laptop", "session-on-a-shared-computer"];
  const NEW_TOKENS = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;
  const PREVIOUS_TOKENS = {
    tokenSet: { access_token: "previous-access-token" },
  } as NodeSavedSession;

  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [mocks.restore, mocks.serverRevoke, mocks.tokensGet, mocks.tokensSet]) {
      mock.mockReset();
    }
    mocks.isExpectedSessionError.mockReturnValue(false);
    mocks.endAllElevatedSessions.mockResolvedValue(undefined);
  });

  it("ends every session of the account along with the elevated sessions they opened", async () => {
    const state = installSessionStore(STALE);

    await endAccountSessions(ALICE);

    expect(state.records.size).toBe(0);
    expect(state.listed.size).toBe(0);
    for (const id of STALE) {
      expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(id);
    }
  });

  it("ends previous account sessions before storing new tokens when previous tokens were revoked", async () => {
    const state = installSessionStore(STALE);
    mocks.restore.mockRejectedValue(new Error("TokenRefreshError: The session was revoked"));
    mocks.isExpectedSessionError.mockReturnValue(true);
    mocks.tokensSet.mockImplementation(async () => {
      // Old sessions must be wiped before new tokens become valid.
      expect(state.records.size).toBe(0);
    });

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    expect(mocks.restore).toHaveBeenCalledWith(ALICE, true);
    expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    expect(state.records.size).toBe(0);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("ends previous sessions and logs when the authorization server cannot confirm previous tokens", async () => {
    const state = installSessionStore(STALE);
    const failure = new Error("fetch failed");
    mocks.restore.mockRejectedValue(failure);

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    expect(state.records.size).toBe(0);
    expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });

  it("keeps other browsers signed in while previous tokens are valid, storing new tokens before revoking old ones", async () => {
    const state = installSessionStore(STALE);
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    mocks.tokensGet.mockResolvedValue(PREVIOUS_TOKENS);
    mocks.serverRevoke.mockImplementation(async () => {
      // New tokens must already be stored so concurrent requests never see missing tokens.
      expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    });

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    expect(state.records.size).toBe(STALE.length);
    expect(state.listed.size).toBe(STALE.length);
    expect(mocks.endAllElevatedSessions).not.toHaveBeenCalled();
    expect(mocks.serverRevoke).toHaveBeenCalledWith("previous-access-token");
  });

  it.each([
    ["StoreUnavailableError", () => new mocks.StoreUnavailableError("Valkey request failed")],
    ["LockTimeoutError", () => new mocks.LockTimeoutError("Timed out waiting for lock")],
    [
      "AggregateError wrapping StoreUnavailableError",
      () => new AggregateError([new mocks.StoreUnavailableError("Valkey request failed")]),
    ],
  ])("aborts sign-in without signing anyone out on %s", async (_label, makeFailure) => {
    const state = installSessionStore(STALE);
    const failure = makeFailure();
    mocks.restore.mockRejectedValue(failure);

    await expect(replaceOAuthSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

    expect(state.records.size).toBe(STALE.length);
    expect(state.listed.size).toBe(STALE.length);
    expect(mocks.tokensSet).not.toHaveBeenCalled();
    expect(mocks.isExpectedSessionError).not.toHaveBeenCalled();
  });
});
