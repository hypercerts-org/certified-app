import { FIXED_NOW_MS } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

type KvEntry = { value: string; expiresAt: number };
type SetEntry = { members: Set<string>; expiresAt: number };
type RecordedCall = {
  url: string;
  nsid: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
};

/**
 * In-memory Valkey with realistic TTL semantics: `expire` replaces a key's
 * TTL rather than adding to it, and expired keys vanish on read.
 */
const fakeValkey = vi.hoisted(() => {
  const kv = new Map<string, KvEntry>();
  const sets = new Map<string, SetEntry>();
  const counters = new Map<string, number>();
  let nowMs = 0;
  let down = false;

  const isExpired = (expiresAt: number) => expiresAt <= nowMs;

  const readKv = (key: string): string | undefined => {
    const entry = kv.get(key);
    if (!entry) return undefined;
    if (isExpired(entry.expiresAt)) {
      kv.delete(key);
      return undefined;
    }
    return entry.value;
  };

  const readSet = (key: string): SetEntry | undefined => {
    const entry = sets.get(key);
    if (!entry) return undefined;
    if (isExpired(entry.expiresAt)) {
      sets.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    reset(initialMs: number) {
      kv.clear();
      sets.clear();
      counters.clear();
      nowMs = initialMs;
      down = false;
    },
    advanceSeconds(seconds: number) {
      nowMs += seconds * 1000;
    },
    clearIndexes() {
      sets.clear();
    },
    setDown(value: boolean) {
      down = value;
    },
    getDown() {
      return down;
    },
    setKv(key: string, value: string, ttlSeconds?: number) {
      kv.set(key, {
        value,
        expiresAt: ttlSeconds === undefined ? Number.POSITIVE_INFINITY : nowMs + ttlSeconds * 1000,
      });
    },
    readKv,
    deleteKey(key: string) {
      kv.delete(key);
      sets.delete(key);
    },
    addToSet(key: string, member: string) {
      let entry = readSet(key);
      if (!entry) {
        entry = { members: new Set(), expiresAt: Number.POSITIVE_INFINITY };
        sets.set(key, entry);
      }
      entry.members.add(member);
    },
    removeFromSet(key: string, member: string) {
      readSet(key)?.members.delete(member);
    },
    membersOf(key: string): string[] {
      return [...(readSet(key)?.members ?? [])];
    },
    expireKey(key: string, seconds: number) {
      const expiresAt = nowMs + seconds * 1000;
      const kvEntry = readKv(key);
      if (kvEntry !== undefined) kv.set(key, { value: kvEntry, expiresAt });
      const setEntry = readSet(key);
      if (setEntry) setEntry.expiresAt = expiresAt;
    },
    incrementCounter(name: string) {
      const next = (counters.get(name) ?? 0) + 1;
      counters.set(name, next);
      return next;
    },
  };
});

const pds = vi.hoisted(() => ({
  getPdsUrl: vi.fn(async () => "https://pds.example"),
  fetchPublicUrl: vi.fn(),
  calls: [] as RecordedCall[],
}));

vi.mock("@/server/auth/stores", () => ({
  createJsonStore: (prefix: string, ttlSeconds: number) => ({
    get: async (key: string) => {
      if (fakeValkey.getDown()) throw new Error("Valkey down");
      const raw = fakeValkey.readKv(`certified:${prefix}${key}`);
      const value: unknown = raw ? JSON.parse(raw) : undefined;
      return value;
    },
    set: async (key: string, value: unknown) => {
      if (fakeValkey.getDown()) throw new Error("Valkey down");
      fakeValkey.setKv(`certified:${prefix}${key}`, JSON.stringify(value), ttlSeconds);
    },
    del: async (key: string) => {
      if (fakeValkey.getDown()) throw new Error("Valkey down");
      fakeValkey.deleteKey(`certified:${prefix}${key}`);
    },
  }),
}));

vi.mock("@/server/valkey", () => ({
  getStoreKey: (name: string) => `certified:${name}`,
  countInWindow: async (name: string) => {
    if (fakeValkey.getDown()) throw new Error("Valkey down");
    return fakeValkey.incrementCounter(name);
  },
  runValkeyCommand: async <T>(op: (client: unknown) => Promise<T>): Promise<T> => {
    if (fakeValkey.getDown()) throw new Error("Valkey down");
    const fakeClient = {
      sMembers: async (key: string) => fakeValkey.membersOf(key),
      sRem: async (key: string, member: string) => {
        fakeValkey.removeFromSet(key, member);
      },
      del: async (key: string) => {
        fakeValkey.deleteKey(key);
      },
      multi: () => {
        const ops: (() => void)[] = [];
        const chain = {
          set: (key: string, raw: string, opts?: { expiration?: { value?: number } }) => {
            ops.push(() => {
              fakeValkey.setKv(key, raw, opts?.expiration?.value);
            });
            return chain;
          },
          sAdd: (key: string, member: string) => {
            ops.push(() => {
              fakeValkey.addToSet(key, member);
            });
            return chain;
          },
          expire: (key: string, seconds: number) => {
            ops.push(() => {
              fakeValkey.expireKey(key, seconds);
            });
            return chain;
          },
          exec: async () => {
            for (const run of ops) run();
            return [];
          },
        };
        return chain;
      },
    };
    return op(fakeClient);
  },
}));

vi.mock("@/server/external/identity", () => ({
  getPdsUrl: (...args: unknown[]) => pds.getPdsUrl(...(args as [])),
  fetchPublicUrl: (url: string, init?: RequestInit) => {
    const pathname = new URL(url).pathname;
    pds.calls.push({
      url,
      nsid: pathname.replace(/^\/xrpc\//, ""),
      method: init?.method ?? "GET",
      headers: { ...((init?.headers as Record<string, string> | undefined) ?? {}) },
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return pds.fetchPublicUrl(url, init);
  },
}));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import {
  callElevatedPds,
  endAllElevatedSessions,
  endElevatedSession,
  hasElevatedSession,
  startElevatedSession,
  verifyGroupPassword,
} from "./elevated-session";

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
const GROUP = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;
const GROUP_2 = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb" as const;
const SESS_A = "session-hash-a";
const SESS_B = "session-hash-b";

const callsTo = (nsid: string) => pds.calls.filter((call) => call.nsid === nsid);

describe("elevated PDS sessions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeValkey.reset(FIXED_NOW_MS);
    pds.calls.length = 0;
    pds.getPdsUrl.mockResolvedValue("https://pds.example");
    pds.fetchPublicUrl.mockReset();
  });

  it("refuses to store a session if the PDS returns a different DID than requested", async () => {
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ did: GROUP, accessJwt: "acc", refreshJwt: "ref" }),
    );
    const scope = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };

    expect(await startElevatedSession(scope, "secret")).toEqual({ status: "unavailable" });
    expect(await hasElevatedSession(scope)).toBe(false);
  });

  it("fails closed when Valkey is down during unlock rate limiting", async () => {
    fakeValkey.setDown(true);

    const res = await startElevatedSession(
      { kind: "personal", callerDid: ALICE, sessionId: SESS_A },
      "secret",
    );
    expect(res).toEqual({ status: "unavailable" });
    expect(pds.calls).toHaveLength(0);
  });

  it("binds elevated sessions to the browser app session so another browser cannot reuse step-up", async () => {
    const scopeA = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    const scopeB = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_B };
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ did: ALICE, accessJwt: "acc", refreshJwt: "ref" }),
    );

    expect(await startElevatedSession(scopeA, "secret")).toEqual({ status: "ok" });
    expect(await hasElevatedSession(scopeA)).toBe(true);
    expect(await hasElevatedSession(scopeB)).toBe(false);
    expect(await callElevatedPds(scopeB, "com.atproto.server.listAppPasswords")).toEqual({
      kind: "locked",
    });
  });

  it("checks the per-caller limit before incrementing the shared group target counter", async () => {
    pds.fetchPublicUrl.mockImplementation(async () =>
      Response.json({ error: "AuthenticationRequired" }, { status: 401 }),
    );
    const scope = { kind: "group" as const, callerDid: ALICE, groupDid: GROUP, sessionId: SESS_A };

    for (let i = 0; i < 10; i++) {
      expect(await startElevatedSession(scope, "wrong")).toEqual({ status: "invalid" });
    }
    // Further attempts by the already-limited caller must not consume the group's shared budget.
    for (let i = 0; i < 15; i++) {
      expect(await startElevatedSession(scope, "wrong")).toEqual({ status: "rateLimited" });
    }
    expect(callsTo("com.atproto.server.createSession")).toHaveLength(10);

    // Another admin still gets their full 10 attempts (bringing shared target total to 20).
    const other = {
      kind: "group" as const,
      callerDid: "did:plc:other" as const,
      groupDid: GROUP,
      sessionId: SESS_B,
    };
    for (let i = 0; i < 10; i++) {
      expect(await startElevatedSession(other, "wrong")).toEqual({ status: "invalid" });
    }
    expect(callsTo("com.atproto.server.createSession")).toHaveLength(20);

    // A third caller hits the shared target cap of 20 immediately.
    const carol = {
      kind: "group" as const,
      callerDid: "did:plc:carol" as const,
      groupDid: GROUP,
      sessionId: "sess-c",
    };
    expect(await startElevatedSession(carol, "wrong")).toEqual({ status: "rateLimited" });
    expect(callsTo("com.atproto.server.createSession")).toHaveLength(20);
  });

  it("maps 2FA required, invalid code, wrong password, and 429 to distinct outcomes", async () => {
    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ error: "AuthFactorTokenRequired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: "InvalidToken" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: "AuthenticationRequired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: "RateLimitExceeded" }, { status: 429 }));

    const scope = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    expect(await startElevatedSession(scope, "pw")).toEqual({ status: "twoFactorRequired" });
    expect(await startElevatedSession(scope, "pw", "000000")).toEqual({
      status: "invalidCode",
    });
    expect(await startElevatedSession(scope, "wrong")).toEqual({ status: "invalid" });
    expect(await startElevatedSession(scope, "pw")).toEqual({ status: "rateLimited" });
  });

  it("omits Content-Type and body on bodyless POST calls, refreshes once on 401, and keeps the sign-out index alive", async () => {
    const scope = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ did: ALICE, accessJwt: "acc-1", refreshJwt: "ref-1" }),
    );
    expect(await startElevatedSession(scope, "secret")).toEqual({ status: "ok" });

    // Advance partway through the 10-minute TTL before triggering a 401 refresh.
    fakeValkey.advanceSeconds(400);

    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ error: "ExpiredToken" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessJwt: "acc-2", refreshJwt: "ref-2" }))
      .mockResolvedValueOnce(Response.json({ tokenRequired: true }));

    const out = await callElevatedPds(scope, "com.atproto.server.requestEmailUpdate", {
      method: "POST",
    });
    expect(out.kind).toBe("ok");

    const emailCalls = callsTo("com.atproto.server.requestEmailUpdate");
    expect(emailCalls).toHaveLength(2);
    expect(emailCalls[0]?.body).toBeUndefined();
    expect(emailCalls[0]?.headers["Content-Type"]).toBeUndefined();
    expect(emailCalls[0]?.headers.Authorization).toBe("Bearer acc-1");
    expect(emailCalls[1]?.headers.Authorization).toBe("Bearer acc-2");

    const refreshCalls = callsTo("com.atproto.server.refreshSession");
    expect(refreshCalls).toHaveLength(1);
    expect(refreshCalls[0]?.headers.Authorization).toBe("Bearer ref-1");

    // Advance past the original 600s TTL (now at 700s), still inside the refreshed 600s window.
    fakeValkey.advanceSeconds(300);
    expect(await hasElevatedSession(scope)).toBe(true);

    // Even if the browser index had expired before a refresh, refresh re-populates it so sign-out revokes the latest refreshJwt.
    fakeValkey.clearIndexes();
    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ error: "ExpiredToken" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessJwt: "acc-3", refreshJwt: "ref-3" }))
      .mockResolvedValueOnce(Response.json({ tokenRequired: true }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await callElevatedPds(scope, "com.atproto.server.requestEmailUpdate", { method: "POST" });
    await endAllElevatedSessions(SESS_A);

    expect(await hasElevatedSession(scope)).toBe(false);
    const deleteCalls = callsTo("com.atproto.server.deleteSession");
    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0]?.headers.Authorization).toBe("Bearer ref-3");
  });

  it("expires elevated sessions once the replaced 10-minute TTL elapses after refresh", async () => {
    const scope = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ did: ALICE, accessJwt: "acc-1", refreshJwt: "ref-1" }))
      .mockResolvedValueOnce(Response.json({ error: "ExpiredToken" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessJwt: "acc-2", refreshJwt: "ref-2" }))
      .mockResolvedValueOnce(Response.json({ ok: true }));

    await startElevatedSession(scope, "secret");
    fakeValkey.advanceSeconds(300);
    await callElevatedPds(scope, "com.atproto.server.listAppPasswords");

    // TTL is replaced to 600s at refresh, not extended additively to 1200s.
    fakeValkey.advanceSeconds(601);
    expect(await hasElevatedSession(scope)).toBe(false);
    expect(await callElevatedPds(scope, "com.atproto.server.listAppPasswords")).toEqual({
      kind: "locked",
    });
  });

  // Or Valkey would keep one for every browser that ever unlocked an account.
  it("lets the sign-out index expire along with the sessions it lists", async () => {
    const scope = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    const index = `certified:elevated-index:${SESS_A}`;
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ did: ALICE, accessJwt: "acc-1", refreshJwt: "ref-1" }),
    );

    await startElevatedSession(scope, "secret");
    fakeValkey.advanceSeconds(599);
    expect(fakeValkey.membersOf(index)).toHaveLength(1);

    fakeValkey.advanceSeconds(1);
    expect(fakeValkey.membersOf(index)).toEqual([]);
  });

  it("revokes the remote PDS session and clears Valkey on endElevatedSession", async () => {
    const scope = { kind: "group" as const, callerDid: ALICE, groupDid: GROUP, sessionId: SESS_A };
    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ did: GROUP, accessJwt: "a", refreshJwt: "r" }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await startElevatedSession(scope, "group-pw");
    expect(await hasElevatedSession(scope)).toBe(true);

    await endElevatedSession(scope);
    expect(await hasElevatedSession(scope)).toBe(false);

    const deleteCalls = callsTo("com.atproto.server.deleteSession");
    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0]?.headers.Authorization).toBe("Bearer r");
  });

  it("ends and revokes every elevated session for a browser on endAllElevatedSessions without touching other browsers", async () => {
    const personalA = { kind: "personal" as const, callerDid: ALICE, sessionId: SESS_A };
    const groupA1 = {
      kind: "group" as const,
      callerDid: ALICE,
      groupDid: GROUP,
      sessionId: SESS_A,
    };
    const groupA2 = {
      kind: "group" as const,
      callerDid: ALICE,
      groupDid: GROUP_2,
      sessionId: SESS_A,
    };
    const groupB = { kind: "group" as const, callerDid: ALICE, groupDid: GROUP, sessionId: SESS_B };

    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ did: ALICE, accessJwt: "a0", refreshJwt: "ref-p" }))
      .mockResolvedValueOnce(Response.json({ did: GROUP, accessJwt: "a1", refreshJwt: "ref-g1" }))
      .mockResolvedValueOnce(Response.json({ did: GROUP_2, accessJwt: "a2", refreshJwt: "ref-g2" }))
      .mockResolvedValueOnce(Response.json({ did: GROUP, accessJwt: "b1", refreshJwt: "ref-b1" }))
      .mockResolvedValue(new Response(null, { status: 200 }));

    await startElevatedSession(personalA, "pw");
    await startElevatedSession(groupA1, "pw");
    await startElevatedSession(groupA2, "pw");
    await startElevatedSession(groupB, "pw");

    await endAllElevatedSessions(SESS_A);

    expect(await hasElevatedSession(personalA)).toBe(false);
    expect(await hasElevatedSession(groupA1)).toBe(false);
    expect(await hasElevatedSession(groupA2)).toBe(false);
    expect(await hasElevatedSession(groupB)).toBe(true);

    const revokedTokens = callsTo("com.atproto.server.deleteSession")
      .map((call) => call.headers.Authorization)
      .sort();
    expect(revokedTokens).toEqual(["Bearer ref-g1", "Bearer ref-g2", "Bearer ref-p"]);
  });

  it("verifies group password reset and cleans up the probe session", async () => {
    pds.fetchPublicUrl
      .mockResolvedValueOnce(Response.json({ did: GROUP, accessJwt: "a", refreshJwt: "probe-ref" }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    expect(await verifyGroupPassword(GROUP, "new-password")).toBe(true);
    expect(callsTo("com.atproto.server.deleteSession").map((c) => c.headers.Authorization)).toEqual(
      ["Bearer probe-ref"],
    );

    // 2FA required still proves the password matches this group.
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ error: "AuthFactorTokenRequired" }, { status: 401 }),
    );
    expect(await verifyGroupPassword(GROUP, "new-password")).toBe(true);

    // 401 without 2FA means a different account was reset.
    pds.fetchPublicUrl.mockResolvedValueOnce(
      Response.json({ error: "AuthenticationRequired" }, { status: 401 }),
    );
    expect(await verifyGroupPassword(GROUP, "new-password")).toBe(false);
  });
});
