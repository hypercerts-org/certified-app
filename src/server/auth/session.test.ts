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
  sessionStore: {
    get: mocks.tokensGet,
    setArgs: (did: string, tokens: unknown) => [
      `certified:oauth:session:${did}`,
      JSON.stringify(tokens),
      {},
    ],
  },
}));
vi.mock("@/server/valkey", () => ({
  store: mocks.store,
  storeKey: (name: string) => `certified:${name}`,
  StoreUnavailableError: mocks.StoreUnavailableError,
}));

const { endAccountSessions, endAppSession, finishSignInSession } = await import("./session");
const { signOut } = await import("@/actions/auth");

const RAW_TOKEN = "raw-session-token-123";
const SESSION_ID = createHash("sha256").update(RAW_TOKEN).digest("hex");
const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const TOKENS_KEY = `certified:oauth:session:${ALICE}`;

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

  it("commits OAuth tokens and registers the new browser session under a single session-lifecycle lock", async () => {
    const newTokens = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;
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

    mocks.restore.mockImplementation(async () => {
      expect(lockHeld).toBe(true);
      throw new Error("no previous session");
    });
    mocks.isExpectedSessionError.mockReturnValue(true);
    const tx = {
      set: vi.fn(() => tx),
      sAdd: vi.fn(() => tx),
      expire: vi.fn(() => tx),
      exec: vi.fn(async () => {
        expect(lockHeld).toBe(true);
        return [];
      }),
    };
    const fakeRedis = {
      sMembers: vi.fn(async () => []),
      multi: () => tx,
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );

    await finishSignInSession(ALICE, newTokens);

    // One lock acquisition covers both token replacement and app session registration,
    // so endAppSession({ revokeIfLast: true }) cannot interleave between them.
    expect(mocks.requestLock).toHaveBeenCalledTimes(1);
    expect(tx.set).toHaveBeenCalledWith(TOKENS_KEY, JSON.stringify(newTokens), {});
    expect(tx.sAdd).toHaveBeenCalledWith(`certified:account-sessions:${ALICE}`, expect.any(String));
    expect(tx.exec).toHaveBeenCalledTimes(1);
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_session",
      expect.any(String),
      expect.objectContaining({ maxAge: 30 * 24 * 60 * 60 }),
    );
    expect(mocks.cookieSet).toHaveBeenCalledWith(
      "certified_acting_as",
      "",
      expect.objectContaining({ maxAge: 0 }),
    );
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
    const tokens = new Map([[TOKENS_KEY, JSON.stringify(PREVIOUS_TOKENS)]]);
    const fakeRedis = {
      get: async (key: string) => (records.has(key) ? JSON.stringify({ did: ALICE }) : null),
      sMembers: async () => [...listed],
      del: async (keys: string | string[]) => {
        for (const key of [keys].flat()) records.delete(key);
      },
      sRem: async (_account: string, ids: string | string[]) => {
        for (const id of [ids].flat()) listed.delete(id);
      },
      multi: () => {
        const ops: Array<() => void> = [];
        const tx = {
          set: (key: string, value: string) => {
            ops.push(() => (key === TOKENS_KEY ? tokens.set(key, value) : records.add(key)));
            return tx;
          },
          sAdd: (_account: string, id: string) => {
            ops.push(() => listed.add(id));
            return tx;
          },
          expire: () => tx,
          exec: async () => {
            for (const op of ops) op();
            return [];
          },
        };
        return tx;
      },
    };
    mocks.store.mockImplementation(async (op: (r: typeof fakeRedis) => Promise<unknown>) =>
      op(fakeRedis),
    );
    return {
      records,
      listed,
      storedTokens: () => JSON.parse(tokens.get(TOKENS_KEY) ?? "null"),
      failOn: (command: "get" | "multi", failure: Error) => {
        fakeRedis[command] = () => {
          throw failure;
        };
      },
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestLock.mockImplementation(async (_name: string, fn: () => Promise<unknown>) => fn());
    for (const mock of [mocks.restore, mocks.serverRevoke, mocks.tokensGet]) {
      mock.mockReset();
    }
    mocks.isExpectedSessionError.mockReturnValue(false);
    mocks.endAllElevatedSessions.mockResolvedValue(undefined);
    mocks.cookieGet.mockReturnValue(undefined);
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
    mocks.endAllElevatedSessions.mockImplementation(async () => {
      // Once the new tokens are stored, a session record is worth them.
      expect([...left.records]).toEqual([]);
      expect(left.storedTokens()).toEqual(PREVIOUS_TOKENS);
    });

    await finishSignInSession(ALICE, NEW_TOKENS);

    // Only a forced refresh shows a revocation at the authorization server.
    expect(mocks.restore).toHaveBeenCalledWith(ALICE, true);
    expect(left.storedTokens()).toEqual(NEW_TOKENS);
    for (const id of STALE) {
      expect(left.listed.has(id)).toBe(false);
      expect(left.records.has(`certified:session:${id}`)).toBe(false);
    }
    expect(left.listed.size).toBe(1);
    expect(left.records.size).toBe(1);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("ends them too when the authorization server can't say whether the previous tokens are good", async () => {
    const left = valkeyWith(STALE);
    // Failing the sign-in instead would lock out an account whose previous
    // server is gone for good.
    const failure = new Error("fetch failed");
    mocks.restore.mockRejectedValue(failure);

    await finishSignInSession(ALICE, NEW_TOKENS);

    for (const id of STALE) expect(left.listed.has(id)).toBe(false);
    expect(left.listed.size).toBe(1);
    expect(left.storedTokens()).toEqual(NEW_TOKENS);
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });

  it("keeps the other browsers signed in while the previous tokens are good, and revokes those once the new ones are stored", async () => {
    const left = valkeyWith(STALE);
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    mocks.tokensGet.mockResolvedValue(PREVIOUS_TOKENS);
    mocks.serverRevoke.mockImplementation(async () => {
      // Never a moment without tokens: another browser's request would read
      // that as a gone OAuth session.
      expect(left.storedTokens()).toEqual(NEW_TOKENS);
      // New browser session is already registered before releasing the lock.
      expect(left.listed.size).toBe(STALE.length + 1);
    });

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(left.records.size).toBe(STALE.length + 1);
    expect(left.listed.size).toBe(STALE.length + 1);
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

      await expect(finishSignInSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

      expect(left.records.size).toBe(STALE.length);
      expect(left.listed.size).toBe(STALE.length);
      expect(left.storedTokens()).toEqual(PREVIOUS_TOKENS);
      expect(mocks.cookieSet).not.toHaveBeenCalled();
      expect(mocks.isExpectedSessionError).not.toHaveBeenCalled();
    }
  });

  // The caller revokes the new tokens when this fails. Had they been stored
  // already, every browser of the account would be left with revoked tokens.
  it("leaves the stored tokens and every session, this browser's too, when the new ones can't be written", async () => {
    const left = valkeyWith([SESSION_ID, ...STALE]);
    const failure = new mocks.StoreUnavailableError("Valkey request failed");
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    mocks.tokensGet.mockResolvedValue(PREVIOUS_TOKENS);
    left.failOn("multi", failure);

    await expect(finishSignInSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

    expect(left.storedTokens()).toEqual(PREVIOUS_TOKENS);
    expect([...left.listed]).toEqual([SESSION_ID, ...STALE]);
    expect(left.records.size).toBe(STALE.length + 1);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  /** The session cookie this browser is left with. */
  const sessionCookie = () =>
    mocks.cookieSet.mock.calls.filter(([name]) => name === "certified_session").at(-1)?.[1];

  // A session id from before sign-in must not live on (session fixation).
  it("ends this browser's previous session once the new one is stored", async () => {
    const left = valkeyWith([SESSION_ID]);
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(left.records.has(`certified:session:${SESSION_ID}`)).toBe(false);
    expect(left.records.size).toBe(1);
    expect(sessionCookie()).toBeTruthy();
  });

  // The new tokens are in use by then: an error would have the caller revoke them.
  it("still signs in when the previous session can't be ended", async () => {
    const left = valkeyWith([SESSION_ID]);
    const failure = new mocks.StoreUnavailableError("Valkey request failed");
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    left.failOn("get", failure);

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(left.storedTokens()).toEqual(NEW_TOKENS);
    expect(sessionCookie()).toBeTruthy();
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });
});
