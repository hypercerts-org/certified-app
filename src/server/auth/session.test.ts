import { createHash } from "node:crypto";
import type { NodeSavedSession } from "@atproto/oauth-client-node";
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
  requestLock: vi.fn(async (_name: string, fn: () => Promise<unknown>) => fn()),
  forgetMemberships: vi.fn(),
  updateTag: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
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
vi.mock("./lock", () => ({
  LockTimeoutError: mocks.LockTimeoutError,
  requestLock: mocks.requestLock,
}));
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

const { createAppSession, endAccountSessions, endAppSession, replaceOAuthSession } = await import(
  "./session"
);
const { signOut } = await import("@/actions/auth");

const RAW_TOKEN = "raw-session-token-123";
const SESSION_ID = createHash("sha256").update(RAW_TOKEN).digest("hex");
const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";

describe("endAppSession and signOut elevated-session cleanup (F33)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestLock.mockImplementation(async (_name: string, fn: () => Promise<unknown>) => fn());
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
    expect(mocks.requestLock).not.toHaveBeenCalled();
  });

  it("serializes the last-session check and OAuth revocation under the session-lifecycle lock", async () => {
    let lockHeld = false;
    mocks.requestLock.mockImplementation(async (name: string, fn: () => Promise<unknown>) => {
      // Must not reuse the bare DID key used by the OAuth client's refresh lock.
      expect(name).toBe(`session-lifecycle:${ALICE}`);
      lockHeld = true;
      try {
        return await fn();
      } finally {
        lockHeld = false;
      }
    });

    const fakeRedis = {
      get: vi.fn(async () => JSON.stringify({ did: ALICE, createdAt: "2026-01-01T00:00:00.000Z" })),
      del: vi.fn(async () => 1),
      sRem: vi.fn(async () => 1),
      sMembers: vi.fn(async () => {
        expect(lockHeld).toBe(true);
        return [];
      }),
      sCard: vi.fn(async () => {
        expect(lockHeld).toBe(true);
        return 0;
      }),
      exists: vi.fn(async () => 0),
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );
    mocks.revoke.mockImplementation(async () => {
      expect(lockHeld).toBe(true);
    });

    await endAppSession({ revokeIfLast: true });

    expect(mocks.requestLock).toHaveBeenCalledTimes(1);
    expect(mocks.revoke).toHaveBeenCalledWith(ALICE);
    expect(lockHeld).toBe(false);
  });

  it("does not revoke OAuth tokens under the lock when another active browser session remains", async () => {
    const activeOther = "other-active-session-id";
    const expiredOther = "other-expired-session-id";
    const accountSet = new Set([SESSION_ID, activeOther, expiredOther]);
    const liveKeys = new Set([
      `certified:session:${SESSION_ID}`,
      `certified:session:${activeOther}`,
    ]);

    const fakeRedis = {
      get: vi.fn(async () => JSON.stringify({ did: ALICE, createdAt: "2026-01-01T00:00:00.000Z" })),
      del: vi.fn(async (key: string) => {
        liveKeys.delete(key);
        return 1;
      }),
      sRem: vi.fn(async (_account: string, member: string) => {
        accountSet.delete(member);
        return 1;
      }),
      sMembers: vi.fn(async () => [...accountSet]),
      exists: vi.fn(async (key: string) => (liveKeys.has(key) ? 1 : 0)),
      sCard: vi.fn(async () => accountSet.size),
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );

    await endAppSession({ revokeIfLast: true });

    expect(mocks.requestLock).toHaveBeenCalledWith(
      `session-lifecycle:${ALICE}`,
      expect.any(Function),
    );
    expect(accountSet).toEqual(new Set([activeOther]));
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("registers new browser sessions under the same session-lifecycle lock as sign-out", async () => {
    let lockHeld = false;
    mocks.requestLock.mockImplementation(async (name: string, fn: () => Promise<unknown>) => {
      expect(name).toBe(`session-lifecycle:${ALICE}`);
      lockHeld = true;
      try {
        return await fn();
      } finally {
        lockHeld = false;
      }
    });

    const tx = {
      set: vi.fn(() => tx),
      sAdd: vi.fn(() => tx),
      expire: vi.fn(() => tx),
      exec: vi.fn(async () => {
        expect(lockHeld).toBe(true);
        return [];
      }),
    };
    mocks.store.mockImplementation(
      async (op: (r: { multi: () => typeof tx }) => Promise<unknown>) => op({ multi: () => tx }),
    );

    await createAppSession(ALICE);

    expect(mocks.requestLock).toHaveBeenCalledTimes(1);
    expect(tx.sAdd).toHaveBeenCalledWith(`certified:account-sessions:${ALICE}`, expect.any(String));
    expect(tx.exec).toHaveBeenCalledTimes(1);
    expect(lockHeld).toBe(false);
  });
});

describe("app sessions end with the OAuth tokens they were opened under", () => {
  // A session record holds only the DID. If one outlived the account's tokens,
  // whoever kept its cookie would be signed in again as soon as the account's
  // next sign-in stored new tokens.
  const STALE = ["session-on-a-lost-laptop", "session-on-a-shared-computer"];
  const NEW_TOKENS = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;
  const PREVIOUS_TOKENS = {
    tokenSet: { access_token: "previous-access-token" },
  } as NodeSavedSession;

  /** A Valkey that holds these sessions of ALICE's and answers every command. */
  function valkeyWith(sessionIds: string[]) {
    const records = new Set(sessionIds.map((id) => `certified:session:${id}`));
    const listed = new Set(sessionIds);
    const fakeRedis = {
      sMembers: async () => [...listed],
      del: async (keys: string[]) => {
        for (const key of keys) records.delete(key);
      },
      sRem: async (_account: string, ids: string[]) => {
        for (const id of ids) listed.delete(id);
      },
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );
    return { records, listed };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [mocks.restore, mocks.serverRevoke, mocks.tokensGet, mocks.tokensSet]) {
      mock.mockReset();
    }
    mocks.isExpectedSessionError.mockReturnValue(false);
    mocks.endAllElevatedSessions.mockResolvedValue(undefined);
  });

  it("ends every session of the account, with the elevated sessions they opened", async () => {
    const left = valkeyWith(STALE);

    await endAccountSessions(ALICE);

    expect([...left.records]).toEqual([]);
    expect([...left.listed]).toEqual([]);
    for (const id of STALE) expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(id);
  });

  it("ends the account's sessions before a sign-in stores new tokens, when the previous ones were revoked", async () => {
    const left = valkeyWith(STALE);
    mocks.restore.mockRejectedValue(new Error("TokenRefreshError: The session was revoked"));
    mocks.isExpectedSessionError.mockReturnValue(true);
    mocks.tokensSet.mockImplementation(async () => {
      // From here on a session record is worth the new tokens.
      expect([...left.records]).toEqual([]);
    });

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    // Only a forced refresh shows a revocation at the authorization server.
    expect(mocks.restore).toHaveBeenCalledWith(ALICE, true);
    expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    expect([...left.records]).toEqual([]);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("ends them too when the authorization server can't say whether the previous tokens are good", async () => {
    const left = valkeyWith(STALE);
    // Failing the sign-in instead would lock out an account whose previous
    // server is gone for good.
    const failure = new Error("fetch failed");
    mocks.restore.mockRejectedValue(failure);

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    expect([...left.records]).toEqual([]);
    expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });

  it("keeps the other browsers signed in while the previous tokens are good, and revokes those once the new ones are stored", async () => {
    const left = valkeyWith(STALE);
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    mocks.tokensGet.mockResolvedValue(PREVIOUS_TOKENS);
    mocks.serverRevoke.mockImplementation(async () => {
      // Never a moment without tokens: another browser's request would read
      // that as a gone OAuth session.
      expect(mocks.tokensSet).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    });

    await replaceOAuthSession(ALICE, NEW_TOKENS);

    expect(left.records.size).toBe(STALE.length);
    expect(left.listed.size).toBe(STALE.length);
    expect(mocks.endAllElevatedSessions).not.toHaveBeenCalled();
    expect(mocks.serverRevoke).toHaveBeenCalledWith("previous-access-token");
  });

  it("fails the sign-in and signs nobody out when Valkey or the token lock fails", async () => {
    const failures = [
      // Valkey can refuse the lock's write (out of memory) and still answer
      // the commands that would end the sessions.
      new mocks.StoreUnavailableError("Valkey request failed"),
      new mocks.LockTimeoutError("Timed out waiting for the OAuth request lock"),
      // How the client reports that it could not store the refreshed tokens.
      new AggregateError([new mocks.StoreUnavailableError("Valkey request failed")]),
    ];
    for (const failure of failures) {
      const left = valkeyWith(STALE);
      mocks.restore.mockRejectedValue(failure);

      await expect(replaceOAuthSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

      expect(left.records.size).toBe(STALE.length);
      expect(left.listed.size).toBe(STALE.length);
      expect(mocks.tokensSet).not.toHaveBeenCalled();
      expect(mocks.isExpectedSessionError).not.toHaveBeenCalled();
    }
  });
});
