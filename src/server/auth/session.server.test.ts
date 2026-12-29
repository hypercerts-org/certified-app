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
  StoreUnavailableError: class StoreUnavailableError extends Error {},
  LockTimeoutError: class LockTimeoutError extends Error {},
  requestLock: vi.fn(),
  clearCachedMemberships: vi.fn(),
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
vi.mock("@/server/groups/cgs-members", () => ({
  clearCachedMemberships: mocks.clearCachedMemberships,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));
vi.mock("./config", () => ({
  getOAuthMode: () => "loopback",
  getCookieOptions: (name: string) => ({ name, options: { path: "/" } }),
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
  runValkeyCommand: mocks.store,
  getStoreKey: (name: string) => `certified:${name}`,
  StoreUnavailableError: mocks.StoreUnavailableError,
}));

import { signOut } from "@/actions/auth";
import { endAccountSessions, endAppSession, finishSignInSession } from "./session";

const RAW_TOKEN = "raw-session-token-123";
const SESSION_ID = createHash("sha256").update(RAW_TOKEN).digest("hex");
const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";

const TOKENS_KEY = `certified:oauth:session:${ALICE}`;
const LIFECYCLE_LOCK = `session-lifecycle:${ALICE}`;
const PREVIOUS_TOKENS = {
  tokenSet: { access_token: "previous-access-token" },
} as NodeSavedSession;

/** The lock held right now, if any. */
let heldLock: string | null = null;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requestLock.mockImplementation(async (name: string, fn: () => Promise<unknown>) => {
    heldLock = name;
    try {
      return await fn();
    } finally {
      heldLock = null;
    }
  });
  mocks.redirect.mockImplementation((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  });
  mocks.endAllElevatedSessions.mockResolvedValue(undefined);
  mocks.clearCachedMemberships.mockResolvedValue(undefined);
});

/** In-memory Valkey backing ALICE's session set, session records and OAuth tokens. */
function installSessionStore(sessionIds: string[], activeIds = sessionIds) {
  const records = new Map<string, string>(
    activeIds.map((id) => [
      `certified:session:${id}`,
      JSON.stringify({ did: ALICE, createdAt: FIXED_NOW_ISO }),
    ]),
  );
  const listed = new Set(sessionIds);
  const tokens = new Map([[TOKENS_KEY, JSON.stringify(PREVIOUS_TOKENS)]]);
  /** The lock each kind of command last ran under. */
  const lockOf = new Map<string, string | null>();
  const failures = new Map<string, Error>();
  const run = (command: string) => {
    lockOf.set(command, heldLock);
    const failure = failures.get(command);
    if (failure) throw failure;
  };
  const fakeRedis = {
    get: async (key: string) => {
      run("get");
      return records.get(key) ?? null;
    },
    exists: async (key: string) => (records.has(key) ? 1 : 0),
    del: async (keys: string | string[]) => {
      let removed = 0;
      for (const key of [keys].flat()) if (records.delete(key)) removed++;
      return removed;
    },
    sMembers: async () => [...listed],
    sCard: async () => {
      run("sCard");
      return listed.size;
    },
    sRem: async (_account: string, ids: string | string[]) => {
      let removed = 0;
      for (const id of [ids].flat()) if (listed.delete(id)) removed++;
      return removed;
    },
    multi: () => {
      const ops: Array<() => void> = [];
      const tx = {
        set: (key: string, value: string) => {
          ops.push(() => (key === TOKENS_KEY ? tokens : records).set(key, value));
          return tx;
        },
        sAdd: (_account: string, id: string) => {
          ops.push(() => listed.add(id));
          return tx;
        },
        expire: () => tx,
        exec: async () => {
          run("exec");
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
    lockOf,
    storedTokens: (): unknown => JSON.parse(tokens.get(TOKENS_KEY) ?? "null"),
    failOn: (command: "get" | "exec", failure: Error) => failures.set(command, failure),
  };
}

describe("endAppSession and signOut cleanup", () => {
  beforeEach(() => {
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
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
    expect(mocks.clearCachedMemberships).toHaveBeenCalledWith(ALICE);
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
    expect(mocks.requestLock).not.toHaveBeenCalled();
  });

  // Or a sign-in between the check and the revocation would lose its new tokens.
  it("checks for other browsers and revokes under one session-lifecycle lock", async () => {
    const state = installSessionStore([SESSION_ID]);
    // Not the bare DID: the OAuth client locks that one to refresh and revoke.
    mocks.revoke.mockImplementation(async () => expect(heldLock).toBe(LIFECYCLE_LOCK));

    await endAppSession({ revokeIfLast: true });

    expect(mocks.requestLock).toHaveBeenCalledTimes(1);
    expect(state.lockOf.get("sCard")).toBe(LIFECYCLE_LOCK);
    expect(mocks.revoke).toHaveBeenCalledWith(ALICE);
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});

describe("account session lifecycle and zero-downtime OAuth replacement", () => {
  const STALE = ["session-on-a-lost-laptop", "session-on-a-shared-computer"];
  const NEW_TOKENS = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;

  /** The previous tokens still work at the authorization server. */
  const previousTokensAreGood = () => {
    mocks.restore.mockResolvedValue({ server: { revoke: mocks.serverRevoke } });
    mocks.tokensGet.mockResolvedValue(PREVIOUS_TOKENS);
  };

  /** What this browser is left with in cookie `name`. */
  const cookieLeft = (name: string) =>
    mocks.cookieSet.mock.calls.filter(([set]) => set === name).at(-1);

  it("ends every session of the account along with the elevated sessions they opened", async () => {
    const state = installSessionStore(STALE);

    await endAccountSessions(ALICE);

    expect(state.records.size).toBe(0);
    expect(state.listed.size).toBe(0);
    for (const id of STALE) {
      expect(mocks.endAllElevatedSessions).toHaveBeenCalledWith(id);
    }
  });

  // One lock for both, or a sign-out in between could revoke the new tokens.
  it("stores the tokens and this browser's session together, under one session-lifecycle lock", async () => {
    const state = installSessionStore([]);
    mocks.isExpectedSessionError.mockReturnValue(true);
    mocks.restore.mockImplementation(async () => {
      expect(heldLock).toBe(LIFECYCLE_LOCK);
      throw new Error("no previous session");
    });

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(mocks.requestLock).toHaveBeenCalledTimes(1);
    expect(state.lockOf.get("exec")).toBe(LIFECYCLE_LOCK);
    expect(state.storedTokens()).toEqual(NEW_TOKENS);
    const [, token, options] = cookieLeft("certified_session") ?? [];
    expect(options).toMatchObject({ maxAge: 30 * 24 * 60 * 60 });
    // Only the token's hash is stored: a leaked Valkey holds no usable cookie.
    const id = createHash("sha256").update(token).digest("hex");
    expect([...state.listed]).toEqual([id]);
    expect([...state.records.keys()]).toEqual([`certified:session:${id}`]);
    expect(cookieLeft("certified_acting_as")).toEqual([
      "certified_acting_as",
      "",
      expect.objectContaining({ maxAge: 0 }),
    ]);
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("ends previous account sessions before storing new tokens when previous tokens were revoked", async () => {
    const state = installSessionStore(STALE);
    mocks.restore.mockRejectedValue(new Error("TokenRefreshError: The session was revoked"));
    mocks.isExpectedSessionError.mockReturnValue(true);
    mocks.endAllElevatedSessions.mockImplementation(async () => {
      // Once the new tokens are stored, a session record is worth them.
      expect(state.records.size).toBe(0);
      expect(state.storedTokens()).toEqual(PREVIOUS_TOKENS);
    });

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(mocks.restore).toHaveBeenCalledWith(ALICE, true);
    expect(mocks.endAllElevatedSessions).toHaveBeenCalledTimes(STALE.length);
    expect(state.storedTokens()).toEqual(NEW_TOKENS);
    for (const id of STALE) {
      expect(state.listed.has(id)).toBe(false);
      expect(state.records.has(`certified:session:${id}`)).toBe(false);
    }
    expect(state.listed.size).toBe(1);
    expect(state.records.size).toBe(1);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("ends previous sessions and logs when the authorization server cannot confirm previous tokens", async () => {
    const state = installSessionStore(STALE);
    const failure = new Error("fetch failed");
    mocks.restore.mockRejectedValue(failure);

    await finishSignInSession(ALICE, NEW_TOKENS);

    for (const id of STALE) expect(state.listed.has(id)).toBe(false);
    expect(state.listed.size).toBe(1);
    expect(state.records.size).toBe(1);
    expect(state.storedTokens()).toEqual(NEW_TOKENS);
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });

  it("keeps other browsers signed in while previous tokens are valid, storing new tokens before revoking old ones", async () => {
    const state = installSessionStore(STALE);
    previousTokensAreGood();
    mocks.serverRevoke.mockImplementation(async () => {
      // Never a moment without tokens: another browser's request would read
      // that as a gone OAuth session.
      expect(state.storedTokens()).toEqual(NEW_TOKENS);
      expect(state.listed.size).toBe(STALE.length + 1);
    });

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(state.records.size).toBe(STALE.length + 1);
    expect(state.listed.size).toBe(STALE.length + 1);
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

    await expect(finishSignInSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

    expect(state.records.size).toBe(STALE.length);
    expect(state.listed.size).toBe(STALE.length);
    expect(state.storedTokens()).toEqual(PREVIOUS_TOKENS);
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  // The caller revokes the new tokens when this fails. Had they been stored
  // already, every browser of the account would be left with revoked tokens.
  it("leaves the stored tokens and every session, this browser's too, when the new ones can't be written", async () => {
    const state = installSessionStore([SESSION_ID, ...STALE]);
    const failure = new mocks.StoreUnavailableError("Valkey request failed");
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    previousTokensAreGood();
    state.failOn("exec", failure);

    await expect(finishSignInSession(ALICE, NEW_TOKENS)).rejects.toBe(failure);

    expect(state.storedTokens()).toEqual(PREVIOUS_TOKENS);
    expect([...state.listed]).toEqual([SESSION_ID, ...STALE]);
    expect(state.records.size).toBe(STALE.length + 1);
    expect(mocks.serverRevoke).not.toHaveBeenCalled();
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  // A session id from before sign-in must not live on (session fixation).
  it("ends this browser's previous session once the new one is stored", async () => {
    const state = installSessionStore([SESSION_ID]);
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    previousTokensAreGood();

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(state.records.has(`certified:session:${SESSION_ID}`)).toBe(false);
    expect(state.records.size).toBe(1);
    expect(cookieLeft("certified_session")?.[1]).toBeTruthy();
  });

  // The new tokens are in use by then: an error would have the caller revoke them.
  it("still signs in when the previous session can't be ended", async () => {
    const state = installSessionStore([SESSION_ID]);
    const failure = new mocks.StoreUnavailableError("Valkey request failed");
    mocks.cookieGet.mockReturnValue({ value: RAW_TOKEN });
    previousTokensAreGood();
    state.failOn("get", failure);

    await finishSignInSession(ALICE, NEW_TOKENS);

    expect(state.storedTokens()).toEqual(NEW_TOKENS);
    expect(cookieLeft("certified_session")?.[1]).toBeTruthy();
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(String), failure, { did: ALICE });
  });
});
