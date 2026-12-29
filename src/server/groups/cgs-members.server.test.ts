import type { OAuthSession } from "@atproto/oauth-client-node";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const valkey = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  down: false,
  failGet: null as null | ((fullKey: string) => boolean),
}));
const sdk = vi.hoisted(() => ({
  getSdkContext: vi.fn(),
  listGroupMemberships: vi.fn(),
  listGroupMembers: vi.fn(),
}));

vi.mock("@/server/auth/stores", () => ({
  createJsonStore: (prefix: string) => {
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
  getSdkContext: (...args: unknown[]) => sdk.getSdkContext(...args),
}));
vi.mock("@hypercerts-org/sdk/group", () => ({
  listGroupMemberships: (...args: unknown[]) => sdk.listGroupMemberships(...args),
  listGroupMembers: (...args: unknown[]) => sdk.listGroupMembers(...args),
}));

import {
  canEdit,
  clearCachedGroupMembers,
  clearCachedMemberships,
  getGroupMembersForDisplay,
  getGroupMembersFresh,
  getMembershipsForDisplay,
  isMember,
  readCachedGroupMembers,
  readCachedMemberships,
} from "./cgs-members";

const USER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const ORG = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const MEMBER_OF = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const OUTSIDER = "did:plc:cccccccccccccccccccccccc";
const SESSION = { did: USER } as unknown as OAuthSession;
const SDK_CONTEXT = { ctx: true };

beforeEach(() => {
  vi.clearAllMocks();
  valkey.data.clear();
  valkey.down = false;
  valkey.failGet = null;
  sdk.getSdkContext.mockResolvedValue(SDK_CONTEXT);
});

describe("SDK-backed memberships", () => {
  beforeEach(() => {
    sdk.listGroupMemberships.mockResolvedValue({
      items: [
        { groupDid: MEMBER_OF, role: "member", joinedAt: FIXED_NOW_ISO },
        { groupDid: ORG, role: "admin", joinedAt: FIXED_NOW_ISO },
      ],
    });
  });

  it("paginates memberships across pages with limit 100 and cursor", async () => {
    sdk.listGroupMemberships
      .mockResolvedValueOnce({
        items: [{ groupDid: MEMBER_OF, role: "member", joinedAt: FIXED_NOW_ISO }],
        cursor: "next",
      })
      .mockResolvedValueOnce({
        items: [{ groupDid: ORG, role: "admin", joinedAt: FIXED_NOW_ISO }],
      });

    expect(await getMembershipsForDisplay(SESSION)).toEqual([
      { groupDid: MEMBER_OF, role: "member" },
      { groupDid: ORG, role: "admin" },
    ]);
    expect(sdk.getSdkContext).toHaveBeenCalledWith(SESSION);
    expect(sdk.listGroupMemberships).toHaveBeenNthCalledWith(1, SDK_CONTEXT, {
      limit: 100,
      cursor: undefined,
    });
    expect(sdk.listGroupMemberships).toHaveBeenNthCalledWith(2, SDK_CONTEXT, {
      limit: 100,
      cursor: "next",
    });
  });

  it("stops at a matching role even if the following page is unavailable", async () => {
    const member = { items: [{ groupDid: MEMBER_OF, role: "member" }], cursor: "more" };
    sdk.listGroupMemberships
      .mockRejectedValue(new Error("CGS unavailable"))
      .mockResolvedValueOnce(member)
      .mockResolvedValueOnce(member)
      .mockResolvedValueOnce({ items: [], cursor: "next" })
      .mockResolvedValueOnce({ items: [{ groupDid: ORG, role: "admin" }], cursor: "more" });
    expect(await isMember(SESSION, MEMBER_OF)).toBe(true);
    expect(await canEdit(SESSION, MEMBER_OF)).toBe(false);
    expect(await canEdit(SESSION, ORG)).toBe(true);
    await expect(canEdit(SESSION, OUTSIDER)).rejects.toThrow();
  });

  it("checks live membership and edit rights against CGS", async () => {
    expect(await isMember(SESSION, USER)).toBe(true);
    expect(await isMember(SESSION, ORG)).toBe(true);
    expect(await isMember(SESSION, MEMBER_OF)).toBe(true);
    expect(await isMember(SESSION, OUTSIDER)).toBe(false);

    expect(await canEdit(SESSION, USER)).toBe(true);
    expect(await canEdit(SESSION, ORG)).toBe(true);
    expect(await canEdit(SESSION, MEMBER_OF)).toBe(false);
    expect(await canEdit(SESSION, OUTSIDER)).toBe(false);
  });

  it("throws instead of returning false when membership paging is truncated without finding the group", async () => {
    let page = 0;
    sdk.listGroupMemberships.mockImplementation(async () => ({
      items: [
        {
          groupDid: `did:plc:other${++page}`.padEnd(32, "a"),
          role: "member",
          joinedAt: FIXED_NOW_ISO,
        },
      ],
      cursor: `cursor-${page}`,
    }));

    await expect(isMember(SESSION, ORG)).rejects.toThrow(/truncated/i);
    page = 0;
    await expect(canEdit(SESSION, ORG)).rejects.toThrow(/truncated/i);

    // A group found within the page cap still resolves cleanly even when later pages are truncated.
    page = 0;
    sdk.listGroupMemberships.mockImplementation(async () => ({
      items: [
        page === 0
          ? { groupDid: MEMBER_OF, role: "member", joinedAt: FIXED_NOW_ISO }
          : {
              groupDid: `did:plc:other${page}`.padEnd(32, "a"),
              role: "member",
              joinedAt: FIXED_NOW_ISO,
            },
      ],
      cursor: `cursor-${++page}`,
    }));
    expect(await isMember(SESSION, MEMBER_OF)).toBe(true);
    page = 0;
    expect(await canEdit(SESSION, MEMBER_OF)).toBe(false);
  });

  describe("memberships display cache", () => {
    it("caches memberships after one SDK call and reloads after clearCachedMemberships", async () => {
      const first = await getMembershipsForDisplay(SESSION);
      expect(await getMembershipsForDisplay(SESSION)).toEqual(first);
      expect(sdk.listGroupMemberships).toHaveBeenCalledTimes(1);
      expect(await readCachedMemberships(USER)).toEqual(first);

      await clearCachedMemberships(USER);
      expect(await readCachedMemberships(USER)).toBeUndefined();
      await getMembershipsForDisplay(SESSION);
      expect(sdk.listGroupMemberships).toHaveBeenCalledTimes(2);
    });

    it("falls back to CGS when Valkey is unreachable", async () => {
      valkey.down = true;
      expect(await getMembershipsForDisplay(SESSION)).toEqual([
        { groupDid: MEMBER_OF, role: "member" },
        { groupDid: ORG, role: "admin" },
      ]);
    });

    it("never trusts a tampered display cache for permissions: canEdit asks live CGS", async () => {
      await getMembershipsForDisplay(SESSION);
      for (const [key] of valkey.data) {
        valkey.data.set(key, [{ groupDid: MEMBER_OF, role: "owner" }]);
      }

      expect(await canEdit(SESSION, MEMBER_OF)).toBe(false);
    });

    it("does not write back stale memberships if clearCachedMemberships runs while the CGS read is in flight", async () => {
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
        return { items: [{ groupDid: ORG, role: "admin", joinedAt: FIXED_NOW_ISO }] };
      });

      const inFlight = getMembershipsForDisplay(SESSION);
      await started;
      await clearCachedMemberships(USER);
      releaseRead();
      await inFlight;

      expect(await readCachedMemberships(USER)).toBeUndefined();
    });

    it("skips cache write when reading the post-fetch stamp fails in Valkey", async () => {
      let stampReads = 0;
      valkey.failGet = (fullKey) => {
        if (!fullKey.startsWith("cgs:memberships-stamp:")) return false;
        stampReads++;
        return stampReads === 2;
      };

      const memberships = await getMembershipsForDisplay(SESSION);
      expect(memberships).toEqual([
        { groupDid: MEMBER_OF, role: "member" },
        { groupDid: ORG, role: "admin" },
      ]);
      expect(stampReads).toBe(2);
      expect(await readCachedMemberships(USER)).toBeUndefined();
    });
  });
});

describe("SDK-backed group members", () => {
  const OWNER_MEMBER = { did: USER, role: "owner", addedAt: FIXED_NOW_ISO };
  const SECOND_MEMBER = {
    did: MEMBER_OF,
    role: "member",
    addedBy: USER,
    addedAt: "2026-06-16T12:00:00.000Z",
  };

  it("paginates group members across pages preserving member fields", async () => {
    sdk.listGroupMembers
      .mockResolvedValueOnce({ items: [OWNER_MEMBER], cursor: "next" })
      .mockResolvedValueOnce({ items: [SECOND_MEMBER] });

    expect(await getGroupMembersFresh(SESSION, ORG)).toEqual([OWNER_MEMBER, SECOND_MEMBER]);
    expect(sdk.getSdkContext).toHaveBeenCalledWith(SESSION);
    expect(sdk.listGroupMembers).toHaveBeenNthCalledWith(1, SDK_CONTEXT, {
      repo: ORG,
      limit: 100,
      cursor: undefined,
    });
    expect(sdk.listGroupMembers).toHaveBeenNthCalledWith(2, SDK_CONTEXT, {
      repo: ORG,
      limit: 100,
      cursor: "next",
    });
  });

  it("caches group members for display and refreshes after clearCachedGroupMembers", async () => {
    sdk.listGroupMembers.mockResolvedValue({ items: [OWNER_MEMBER] });

    const first = await getGroupMembersForDisplay(SESSION, ORG);
    expect(await getGroupMembersForDisplay(SESSION, ORG)).toEqual(first);
    expect(await readCachedGroupMembers(ORG)).toEqual(first);
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(1);

    await clearCachedGroupMembers(ORG);
    expect(await readCachedGroupMembers(ORG)).toBeUndefined();
    await getGroupMembersForDisplay(SESSION, ORG);
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(2);
  });

  it("refuses cached group roster to a caller absent from it and falls through to live CGS", async () => {
    sdk.listGroupMembers.mockResolvedValueOnce({ items: [OWNER_MEMBER] });
    await getGroupMembersForDisplay(SESSION, ORG);

    const outsiderSession = { did: OUTSIDER } as unknown as OAuthSession;
    sdk.listGroupMembers.mockRejectedValueOnce(new Error("Not a member"));

    await expect(getGroupMembersForDisplay(outsiderSession, ORG)).rejects.toThrow("Not a member");
    expect(sdk.listGroupMembers).toHaveBeenCalledTimes(2);
    expect(sdk.getSdkContext).toHaveBeenLastCalledWith(outsiderSession);
  });

  it("does not write back stale group members if clearCachedGroupMembers runs while CGS read is in flight", async () => {
    let releaseRead!: () => void;
    const released = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const started = new Promise<void>((markStarted) => {
      sdk.listGroupMembers.mockImplementationOnce(async () => {
        markStarted();
        await released;
        return { items: [OWNER_MEMBER] };
      });
    });

    const inFlight = getGroupMembersForDisplay(SESSION, ORG);
    await started;
    await clearCachedGroupMembers(ORG);
    releaseRead();
    await inFlight;

    expect(await readCachedGroupMembers(ORG)).toBeUndefined();
  });

  it("skips group members cache write when reading the post-fetch stamp fails in Valkey", async () => {
    sdk.listGroupMembers.mockResolvedValueOnce({ items: [OWNER_MEMBER] });
    let stampReads = 0;
    valkey.failGet = (fullKey) => {
      if (!fullKey.startsWith("cgs:group-members-stamp:")) return false;
      stampReads++;
      return stampReads === 2;
    };

    const members = await getGroupMembersForDisplay(SESSION, ORG);
    expect(members).toEqual([OWNER_MEMBER]);
    expect(stampReads).toBe(2);
    expect(await readCachedGroupMembers(ORG)).toBeUndefined();
  });

  // Kept for five minutes, a roster cut short would hide members from every admin.
  it("doesn't keep a member list it couldn't read to the end", async () => {
    let page = 0;
    sdk.listGroupMembers.mockImplementation(async () => ({
      items: [OWNER_MEMBER],
      cursor: `page-${++page}`,
    }));

    expect(await getGroupMembersForDisplay(SESSION, ORG)).not.toHaveLength(0);
    expect(await readCachedGroupMembers(ORG)).toBeUndefined();
  });

  it("falls back to CGS for group members when Valkey is unreachable", async () => {
    valkey.down = true;
    sdk.listGroupMembers.mockResolvedValueOnce({ items: [OWNER_MEMBER] });

    expect(await getGroupMembersForDisplay(SESSION, ORG)).toEqual([OWNER_MEMBER]);
  });
});
