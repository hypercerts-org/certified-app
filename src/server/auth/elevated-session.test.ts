import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callElevatedPds,
  endAllElevatedSessions,
  endElevatedSession,
  establishElevatedSession,
  hasElevatedSession,
  verifyGroupPassword,
} from "./elevated-session";

const valkey = vi.hoisted(() => ({
  kv: new Map<string, string>(),
  sets: new Map<string, Set<string>>(),
  expiries: new Map<string, number>(),
  counters: new Map<string, number>(),
  down: false,
}));

const pdsMocks = vi.hoisted(() => ({
  getPdsUrl: vi.fn(async () => "https://pds.example"),
  safeFetch: vi.fn(),
}));

vi.mock("@/server/auth/stores", () => ({
  jsonStore: (prefix: string) => ({
    get: async (key: string) => {
      if (valkey.down) throw new Error("Valkey down");
      const raw = valkey.kv.get(`certified:${prefix}${key}`);
      return raw ? JSON.parse(raw) : undefined;
    },
    set: async (key: string, value: unknown) => {
      if (valkey.down) throw new Error("Valkey down");
      valkey.kv.set(`certified:${prefix}${key}`, JSON.stringify(value));
    },
    del: async (key: string) => {
      if (valkey.down) throw new Error("Valkey down");
      valkey.kv.delete(`certified:${prefix}${key}`);
    },
  }),
}));

vi.mock("@/server/valkey", () => ({
  storeKey: (name: string) => `certified:${name}`,
  countInWindow: async (name: string) => {
    if (valkey.down) throw new Error("Valkey down");
    const count = (valkey.counters.get(name) ?? 0) + 1;
    valkey.counters.set(name, count);
    return count;
  },
  store: async <T>(op: (client: unknown) => Promise<T>): Promise<T> => {
    if (valkey.down) throw new Error("Valkey down");
    const fakeClient = {
      sMembers: async (key: string) => [...(valkey.sets.get(key) ?? [])],
      sRem: async (key: string, member: string) => {
        valkey.sets.get(key)?.delete(member);
      },
      del: async (key: string) => {
        valkey.sets.delete(key);
        valkey.kv.delete(key);
      },
      multi: () => {
        const ops: (() => void)[] = [];
        const chain = {
          set: (key: string, raw: string) => {
            ops.push(() => {
              valkey.kv.set(key, raw);
            });
            return chain;
          },
          sAdd: (key: string, member: string) => {
            ops.push(() => {
              let set = valkey.sets.get(key);
              if (!set) {
                set = new Set();
                valkey.sets.set(key, set);
              }
              set.add(member);
            });
            return chain;
          },
          expire: (key: string, seconds: number) => {
            ops.push(() => {
              valkey.expiries.set(key, (valkey.expiries.get(key) ?? 0) + seconds);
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

vi.mock("@/server/external/identity", () => pdsMocks);
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

const alice = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const group = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const group2 = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const sessA = "session-hash-a";
const sessB = "session-hash-b";

describe("elevated PDS sessions", () => {
  beforeEach(() => {
    valkey.kv.clear();
    valkey.sets.clear();
    valkey.expiries.clear();
    valkey.counters.clear();
    valkey.down = false;
    pdsMocks.getPdsUrl.mockResolvedValue("https://pds.example");
    pdsMocks.safeFetch.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("refuses to store a session if the PDS returns a different DID than requested", async () => {
    pdsMocks.safeFetch.mockResolvedValueOnce(
      Response.json({ did: group, accessJwt: "acc", refreshJwt: "ref" }),
    );
    const scope = { kind: "personal" as const, callerDid: alice, sessionId: sessA };
    const res = await establishElevatedSession(scope, "secret");
    expect(res).toEqual({ status: "unavailable" });
    expect(await hasElevatedSession(scope)).toBe(false);
  });

  it("fails closed when Valkey is down during unlock rate limiting", async () => {
    valkey.down = true;
    const res = await establishElevatedSession(
      { kind: "personal", callerDid: alice, sessionId: sessA },
      "secret",
    );
    expect(res).toEqual({ status: "unavailable" });
    expect(pdsMocks.safeFetch).not.toHaveBeenCalled();
  });

  it("binds elevated sessions to the browser app session so another browser cannot reuse step-up", async () => {
    const scopeA = { kind: "personal" as const, callerDid: alice, sessionId: sessA };
    const scopeB = { kind: "personal" as const, callerDid: alice, sessionId: sessB };
    pdsMocks.safeFetch.mockResolvedValueOnce(
      Response.json({ did: alice, accessJwt: "acc", refreshJwt: "ref" }),
    );

    expect(await establishElevatedSession(scopeA, "secret")).toEqual({ status: "ok" });
    expect(await hasElevatedSession(scopeA)).toBe(true);
    expect(await hasElevatedSession(scopeB)).toBe(false);
    expect(await callElevatedPds(scopeB, "com.atproto.server.listAppPasswords")).toEqual({
      kind: "locked",
    });
  });

  it("checks the caller limit before incrementing the shared target counter", async () => {
    pdsMocks.safeFetch.mockImplementation(async () =>
      Response.json({ error: "AuthenticationRequired" }, { status: 401 }),
    );
    const scope = { kind: "group" as const, callerDid: alice, groupDid: group, sessionId: sessA };
    for (let i = 0; i < 10; i++) {
      expect(await establishElevatedSession(scope, "wrong")).toEqual({ status: "invalid" });
    }
    // 15 more attempts by the already-limited caller must not eat the group's shared budget.
    for (let i = 0; i < 15; i++) {
      expect(await establishElevatedSession(scope, "wrong")).toEqual({ status: "rateLimited" });
    }
    expect(pdsMocks.safeFetch).toHaveBeenCalledTimes(10);

    // Another admin still gets their full 10 attempts (bringing shared target total to 20).
    const other = {
      kind: "group" as const,
      callerDid: "did:plc:other",
      groupDid: group,
      sessionId: sessB,
    };
    for (let i = 0; i < 10; i++) {
      expect(await establishElevatedSession(other, "wrong")).toEqual({ status: "invalid" });
    }
    expect(pdsMocks.safeFetch).toHaveBeenCalledTimes(20);

    // A third caller hits the shared target cap of 20 immediately.
    const carol = {
      kind: "group" as const,
      callerDid: "did:plc:carol",
      groupDid: group,
      sessionId: "sess-c",
    };
    expect(await establishElevatedSession(carol, "wrong")).toEqual({ status: "rateLimited" });
    expect(pdsMocks.safeFetch).toHaveBeenCalledTimes(20);
  });

  it("maps 2FA required, invalid code, and wrong password to distinct outcomes", async () => {
    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ error: "AuthFactorTokenRequired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ error: "InvalidToken" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: "AuthenticationRequired" }, { status: 401 }));

    const scope = { kind: "personal" as const, callerDid: alice, sessionId: sessA };
    expect(await establishElevatedSession(scope, "pw")).toEqual({ status: "twoFactorRequired" });
    expect(await establishElevatedSession(scope, "pw", "000000")).toEqual({
      status: "invalidCode",
    });
    expect(await establishElevatedSession(scope, "wrong")).toEqual({ status: "invalid" });
  });

  it("omits Content-Type and body on bodyless POST calls and refreshes once on 401", async () => {
    const scope = { kind: "personal" as const, callerDid: alice, sessionId: sessA };
    pdsMocks.safeFetch.mockResolvedValueOnce(
      Response.json({ did: alice, accessJwt: "acc-1", refreshJwt: "ref-1" }),
    );
    expect(await establishElevatedSession(scope, "secret")).toEqual({ status: "ok" });

    // First call 401 -> refreshSession succeeds -> retry succeeds.
    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ error: "ExpiredToken" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessJwt: "acc-2", refreshJwt: "ref-2" }))
      .mockResolvedValueOnce(Response.json({ tokenRequired: true }));

    const out = await callElevatedPds(scope, "com.atproto.server.requestEmailUpdate", {
      method: "POST",
    });
    expect(out.kind).toBe("ok");

    // Verify no Content-Type or body was sent to requestEmailUpdate.
    const [, firstInit] = pdsMocks.safeFetch.mock.calls[1] as [string, RequestInit];
    expect(firstInit.body).toBeUndefined();
    expect((firstInit.headers as Record<string, string>)["Content-Type"]).toBeUndefined();

    // Verify retry used refreshed accessJwt and refreshed the index entry/TTL.
    const [, retryInit] = pdsMocks.safeFetch.mock.calls[3] as [string, RequestInit];
    expect((retryInit.headers as Record<string, string>).Authorization).toBe("Bearer acc-2");
    expect(valkey.expiries.get(`certified:elevated-index:${sessA}`)).toBe(1200);
    // Even if the index had expired before refresh, refresh re-populates it so sign-out revokes ref-2.
    valkey.sets.clear();
    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ error: "ExpiredToken" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ accessJwt: "acc-3", refreshJwt: "ref-3" }))
      .mockResolvedValueOnce(Response.json({ tokenRequired: true }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    await callElevatedPds(scope, "com.atproto.server.requestEmailUpdate", { method: "POST" });
    await endAllElevatedSessions(sessA);
    expect(await hasElevatedSession(scope)).toBe(false);
    const lastCall = pdsMocks.safeFetch.mock.calls.at(-1) as [string, RequestInit];
    expect(lastCall[0]).toBe("https://pds.example/xrpc/com.atproto.server.deleteSession");
    expect((lastCall[1].headers as Record<string, string>).Authorization).toBe("Bearer ref-3");
  });

  it("revokes remote session and clears Valkey on endElevatedSession", async () => {
    const scope = { kind: "group" as const, callerDid: alice, groupDid: group, sessionId: sessA };
    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ did: group, accessJwt: "a", refreshJwt: "r" }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await establishElevatedSession(scope, "group-pw");
    expect(await hasElevatedSession(scope)).toBe(true);

    await endElevatedSession(scope);
    expect(await hasElevatedSession(scope)).toBe(false);
    const [delUrl, delInit] = pdsMocks.safeFetch.mock.calls[1] as [string, RequestInit];
    expect(delUrl).toBe("https://pds.example/xrpc/com.atproto.server.deleteSession");
    expect((delInit.headers as Record<string, string>).Authorization).toBe("Bearer r");
  });

  it("ends and revokes every elevated session for a browser on endAllElevatedSessions without touching other browsers", async () => {
    const personalA = { kind: "personal" as const, callerDid: alice, sessionId: sessA };
    const groupA1 = { kind: "group" as const, callerDid: alice, groupDid: group, sessionId: sessA };
    const groupA2 = {
      kind: "group" as const,
      callerDid: alice,
      groupDid: group2,
      sessionId: sessA,
    };
    const groupB = { kind: "group" as const, callerDid: alice, groupDid: group, sessionId: sessB };

    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ did: alice, accessJwt: "a0", refreshJwt: "ref-p" }))
      .mockResolvedValueOnce(Response.json({ did: group, accessJwt: "a1", refreshJwt: "ref-g1" }))
      .mockResolvedValueOnce(Response.json({ did: group2, accessJwt: "a2", refreshJwt: "ref-g2" }))
      .mockResolvedValueOnce(Response.json({ did: group, accessJwt: "b1", refreshJwt: "ref-b1" }))
      .mockResolvedValue(new Response(null, { status: 200 }));

    await establishElevatedSession(personalA, "pw");
    await establishElevatedSession(groupA1, "pw");
    await establishElevatedSession(groupA2, "pw");
    await establishElevatedSession(groupB, "pw");

    await endAllElevatedSessions(sessA);

    expect(await hasElevatedSession(personalA)).toBe(false);
    expect(await hasElevatedSession(groupA1)).toBe(false);
    expect(await hasElevatedSession(groupA2)).toBe(false);
    expect(await hasElevatedSession(groupB)).toBe(true);

    const revoked = pdsMocks.safeFetch.mock.calls
      .filter(([url]) => String(url).endsWith("/xrpc/com.atproto.server.deleteSession"))
      .map(([, init]) => (init as { headers: Record<string, string> }).headers.Authorization)
      .sort();
    expect(revoked).toEqual(["Bearer ref-g1", "Bearer ref-g2", "Bearer ref-p"]);
  });

  it("verifies group password reset and cleans up the probe session", async () => {
    pdsMocks.safeFetch
      .mockResolvedValueOnce(Response.json({ did: group, accessJwt: "a", refreshJwt: "probe-ref" }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    expect(await verifyGroupPassword(group, "new-password")).toBe(true);
    expect(pdsMocks.safeFetch.mock.calls[1]?.[0]).toBe(
      "https://pds.example/xrpc/com.atproto.server.deleteSession",
    );

    // 2FA required still proves the password matches this group.
    pdsMocks.safeFetch.mockResolvedValueOnce(
      Response.json({ error: "AuthFactorTokenRequired" }, { status: 401 }),
    );
    expect(await verifyGroupPassword(group, "new-password")).toBe(true);

    // 401 without 2FA means a different account was reset.
    pdsMocks.safeFetch.mockResolvedValueOnce(
      Response.json({ error: "AuthenticationRequired" }, { status: 401 }),
    );
    expect(await verifyGroupPassword(group, "new-password")).toBe(false);
  });
});
