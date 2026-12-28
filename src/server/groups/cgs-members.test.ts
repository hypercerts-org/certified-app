import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Valkey, as an in-memory map that can be made to fail.
const valkey = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  down: false,
  failGet: null as null | ((fullKey: string) => boolean),
}));
const sdk = vi.hoisted(() => ({
  sdkContext: vi.fn(),
  listGroupMemberships: vi.fn(),
  listGroupMembers: vi.fn(),
}));

vi.mock("@/server/auth/stores", () => ({
  jsonStore: (prefix: string) => {
    const reach = async () => {
      if (valkey.down) throw new Error("Valkey unreachable");
    };
    return {
      get: async (key: string) => {
        await reach();
        if (valkey.failGet?.(prefix + key)) throw new Error("Valkey read failed");
        return valkey.data.get(prefix + key);
      },
      set: async (key: string, value: unknown) => {
        await reach();
        valkey.data.set(prefix + key, value);
      },
      del: async (key: string) => {
        await reach();
        valkey.data.delete(prefix + key);
      },
    };
  },
}));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));
vi.mock("@/server/hypercerts/write/sdk", () => ({
  sdkContext: (...args: unknown[]) => sdk.sdkContext(...args),
}));
vi.mock("@hypercerts-org/sdk/group", () => ({
  listGroupMemberships: (...args: unknown[]) => sdk.listGroupMemberships(...args),
  listGroupMembers: (...args: unknown[]) => sdk.listGroupMembers(...args),
}));

import {
  canEdit,
  forgetGroupMembers,
  forgetMemberships,
  getGroupMembersForDisplay,
  getGroupMembersFresh,
  getMembershipsForDisplay,
  isMember,
  readCachedGroupMembers,
  readCachedMemberships,
} from "./cgs-members";

const user = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const org = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const memberOf = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const outsider = "did:plc:cccccccccccccccccccccccc";
const SESSION = { did: user } as unknown as OAuthSession;
const SDK_CONTEXT = { ctx: true };
const joinedAt = "2026-11-01T00:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  valkey.data.clear();
  valkey.down = false;
  valkey.failGet = null;
  sdk.sdkContext.mockResolvedValue(SDK_CONTEXT);
});

describe("SDK-backed memberships", () => {
  beforeEach(() => {
    sdk.listGroupMemberships.mockResolvedValue({
      items: [
        { groupDid: memberOf, role: "member", joinedAt },
        { groupDid: org, role: "admin", joinedAt },
      ],
    });
  });

  it("lists memberships across pages through the SDK with limit 100 and cursor", async () => {
    sdk.listGroupMemberships
      .mockResolvedValueOnce({
        items: [{ groupDid: memberOf, role: "member", joinedAt }],
        cursor: "next",
      })
      .mockResolvedValueOnce({
        items: [{ groupDid: org, role: "admin", joinedAt }],
      });

    expect(await getMembershipsForDisplay(SESSION)).toEqual([
      { groupDid: memberOf, role: "member" },
      { groupDid: org, role: "admin" },
    ]);
    expect(sdk.sdkContext).toHaveBeenCalledWith(SESSION);
    expect(sdk.listGroupMemberships).toHaveBeenNthCalledWith(1, SDK_CONTEXT, {
      limit: 100,
      cursor: undefined,
    });
    expect(sdk.listGroupMemberships).toHaveBeenNthCalledWith(2, SDK_CONTEXT, {
      limit: 100,
      cursor: "next",
    });
  });

  it("lets the account itself and any organization member pass isMember live against CGS", async () => {
    expect(await isMember(SESSION, user)).toBe(true);
    expect(await isMember(SESSION, org)).toBe(true);
    expect(await isMember(SESSION, memberOf)).toBe(true);
    expect(await isMember(SESSION, outsider)).toBe(false);
  });

  it("lets the account itself and an organization's admins edit, not its members", async () => {
    expect(await canEdit(SESSION, user)).toBe(true);
    expect(await canEdit(SESSION, org)).toBe(true);
    expect(await canEdit(SESSION, memberOf)).toBe(false);
    expect(await canEdit(SESSION, outsider)).toBe(false);
  });

  it("throws instead of returning false when CGS membership paging is truncated without finding the group", async () => {
    let page = 0;
    sdk.listGroupMemberships.mockImplementation(async () => ({
      items: [{ groupDid: `did:plc:other${++page}`.padEnd(32, "a"), role: "member", joinedAt }],
      cursor: `cursor-${page}`,
    }));

    await expect(isMember(SESSION, org)).rejects.toThrow(/truncated/i);
    page = 0;
    await expect(canEdit(SESSION, org)).rejects.toThrow(/truncated/i);

    // A group already found within the cap still resolves cleanly even when truncated.
    page = 0;
    sdk.listGroupMemberships.mockImplementation(async () => ({
      items: [
        page === 0
          ? { groupDid: memberOf, role: "member", joinedAt }
          : { groupDid: `did:plc:other${page}`.padEnd(32, "a"), role: "member", joinedAt },
      ],
      cursor: `cursor-${++page}`,
    }));
    expect(await isMember(SESSION, memberOf)).toBe(true);
    page = 0;
    expect(await canEdit(SESSION, memberOf)).toBe(false);
  });

  describe("memberships for display", () => {
    it("asks CGS once, then shows the cached list without another SDK call", async () => {
      const first = await getMembershipsForDisplay(SESSION);
      expect(await getMembershipsForDisplay(SESSION)).toEqual(first);
      expect(sdk.listGroupMemberships).toHaveBeenCalledTimes(1);
      expect(await readCachedMemberships(user)).toEqual(first);
    });

    it("asks CGS again once the user's cache is forgotten (sign-out)", async () => {
      await getMembershipsForDisplay(SESSION);
      await forgetMemberships(user);
      expect(await readCachedMemberships(user)).toBeUndefined();
      await getMembershipsForDisplay(SESSION);
      expect(sdk.listGroupMemberships).toHaveBeenCalledTimes(2);
    });

    it("falls back to CGS when Valkey is unreachable, rather than failing", async () => {
      valkey.down = true;
      expect(await getMembershipsForDisplay(SESSION)).toEqual([
        { groupDid: memberOf, role: "member" },
        { groupDid: org, role: "admin" },
      ]);
    });

    it("never decides permissions: canEdit asks CGS even when the cache says owner", async () => {
      await getMembershipsForDisplay(SESSION);
      // A stale cache claiming more than CGS now grants.
      for (const [key] of valkey.data) {
        valkey.data.set(key, [{ groupDid: memberOf, role: "owner" }]);
      }
      expect(await canEdit(SESSION, memberOf)).toBe(false);
    });

    it("does not write back stale memberships if forgetMemberships runs while the CGS read is in flight", async () => {
      let releaseRead!: () => void;
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const pending = new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      sdk.listGroupMemberships.mockImplementationOnce(async () => {
        markStarted();
        await pending;
        return { items: [{ groupDid: org, role: "admin", joinedAt }] };
      });

      const inFlight = getMembershipsForDisplay(SESSION);
      await started;
      await forgetMemberships(user);
      releaseRead();
      await inFlight;

      expect(await readCachedMemberships(user)).toBeUndefined();
    });

    it("does not write the membership cache when reading stampAfter fails in Valkey", async () => {
      let stampReads = 0;
      valkey.failGet = (fullKey) => {
        if (!fullKey.startsWith("cgs:memberships-stamp:")) return false;
        stampReads++;
        return stampReads === 2;
      };

      const memberships = await getMembershipsForDisplay(SESSION);
      expect(memberships).toEqual([
        { groupDid: memberOf, role: "member" },
        { groupDid: org, role: "admin" },
      ]);
      expect(stampReads).toBe(2);
      expect(await readCachedMemberships(user)).toBeUndefined();
    });
  });
});

describe("SDK-backed group members", () => {
  it("lists group members across pages through the SDK preserving the member shape", async () => {
    const first = { did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" };
    const second = {
      did: memberOf,
      role: "member",
      addedBy: user,
      addedAt: "2026-11-02T00:00:00.000Z",
    };
    sdk.listGroupMembers
      .mockResolvedValueOnce({ items: [first], cursor: "next" })
      .mockResolvedValueOnce({ items: [second] });

    expect(await getGroupMembersFresh(SESSION, org)).toEqual([first, second]);
    expect(sdk.sdkContext).toHaveBeenCalledWith(SESSION);
    expect(sdk.listGroupMembers).toHaveBeenNthCalledWith(1, SDK_CONTEXT, {
      repo: org,
      limit: 100,
      cursor: undefined,
    });
    expect(sdk.listGroupMembers).toHaveBeenNthCalledWith(2, SDK_CONTEXT, {
      repo: org,
      limit: 100,
      cursor: "next",
    });
  });

  it("caches group members for display and refreshes after forgetGroupMembers", async () => {
    sdk.listGroupMembers.mockResolvedValue({
      items: [{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }],
    });

    const first = await getGroupMembersForDisplay(SESSION, org);
    expect(await getGroupMembersForDisplay(SESSION, org)).toEqual(first);
    expect(await readCachedGroupMembers(org)).toEqual(first);
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(1);

    await forgetGroupMembers(org);
    expect(await readCachedGroupMembers(org)).toBeUndefined();
    await getGroupMembersForDisplay(SESSION, org);
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(2);
  });

  // Kept for five minutes, a roster cut short would hide members from every admin.
  it("doesn't keep a member list it couldn't read to the end", async () => {
    let page = 0;
    sdk.listGroupMembers.mockImplementation(async () => ({
      items: [{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }],
      cursor: `page-${++page}`,
    }));

    expect(await getGroupMembersForDisplay(SESSION, org)).not.toHaveLength(0);
    expect(await readCachedGroupMembers(org)).toBeUndefined();
  });

  it("does not return cached group members to a caller not present in that cached roster", async () => {
    sdk.listGroupMembers.mockResolvedValueOnce({
      items: [{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }],
    });
    await getGroupMembersForDisplay(SESSION, org);

    const outsiderSession = { did: outsider } as unknown as OAuthSession;
    sdk.listGroupMembers.mockRejectedValueOnce(new Error("Not a member"));
    await expect(getGroupMembersForDisplay(outsiderSession, org)).rejects.toThrow("Not a member");
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(2);
    expect(sdk.sdkContext).toHaveBeenLastCalledWith(outsiderSession);
  });

  // A removed member must not come back because someone was loading the page.
  it("does not put back a member list read before forgetGroupMembers ran", async () => {
    let releaseRead!: () => void;
    const released = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const started = new Promise<void>((markStarted) => {
      sdk.listGroupMembers.mockImplementationOnce(async () => {
        markStarted();
        await released;
        return { items: [{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }] };
      });
    });

    const inFlight = getGroupMembersForDisplay(SESSION, org);
    await started;
    await forgetGroupMembers(org);
    releaseRead();
    await inFlight;

    expect(await readCachedGroupMembers(org)).toBeUndefined();
  });

  it("does not write the group members cache when reading stampAfter fails in Valkey", async () => {
    sdk.listGroupMembers.mockResolvedValueOnce({
      items: [{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }],
    });
    let stampReads = 0;
    valkey.failGet = (fullKey) => {
      if (!fullKey.startsWith("cgs:group-members-stamp:")) return false;
      stampReads++;
      return stampReads === 2;
    };

    const members = await getGroupMembersForDisplay(SESSION, org);
    expect(members).toEqual([{ did: user, role: "owner", addedAt: "2026-11-01T00:00:00.000Z" }]);
    expect(stampReads).toBe(2);
    expect(await readCachedGroupMembers(org)).toBeUndefined();
  });
});
