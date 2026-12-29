import { cacheTag } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import { tags } from "@/server/hypercerts/cache";
import { getAccountStats } from "@/server/hypercerts/queries/account-stats";
import { loadFiguresByScope } from "./workspace-overview";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/auth/dal", () => ({}));
vi.mock("@/server/groups/memberships", () => ({}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({}));
vi.mock("@/server/hypercerts/queries", () => import("@/server/hypercerts/queries/account-stats"));

const USER = "did:web:person.test" as const;
const ORG = "did:web:org.test" as const;

function row(did: Did) {
  return {
    did,
    projects: did === USER ? 1 : 2,
    activities: 5,
    lists: 2,
    evaluations: 4,
    followers: 7,
    following: 509,
    endorsementsReceived: 3,
    endorsementsHidden: 4,
    endorsementsGiven: 250,
    badgesAccepted: 301,
    badgesUnanswered: 23,
    badgesRejected: 2,
    badgesAwarded: 6,
    badgesIssued: 123,
    badgesCreated: 122,
  };
}

function respond(accounts: unknown[]) {
  const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) => Response.json({ accounts }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("workspace overview figures", () => {
  it.each([0, 1, 5, 1000])(
    "loads all three scopes for %i organizations in one POST and omits cache tags at 1,000",
    async (n) => {
      const groups = Array.from({ length: n }, (_, i): Did => `did:web:org${i}.test`);
      const actors = [USER, ...groups];
      const fetchMock = respond(actors.map(row));

      const { personal, all, groups: organizations } = await loadFiguresByScope(USER, groups);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url.pathname).toBe("/xrpc/org.hypercerts.view.getAccountStats");
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({ actors }));
      expect(personal.map((figure) => figure.value)).toEqual([1, 3, 423, 7, 509]);
      expect(all.map((figure) => figure.value)).toEqual([1 + 2 * n, 3, 423, 7, 509]);
      expect(organizations.map((figure) => figure.value)).toEqual(
        [2, 3, 423, 7, 509].map((value) => value * n),
      );
      expect(personal[0].href).toBe(`/${USER}/workspace/projects?scope=personal`);
      expect(all[0].href).toBe(`/${USER}/workspace/projects`);
      if (n === 1) expect(organizations[2].href).toBe(`/${groups[0]}/workspace/badges`);
      if (n > 1) {
        expect(organizations[0].href).toBe(`/${USER}/workspace/projects?scope=groups`);
        expect(organizations[2].href).toBe(`/${USER}/workspace/groups`);
      }
      if (n === 1000) {
        expect(cacheTag).not.toHaveBeenCalled();
      } else {
        for (const actor of actors) {
          expect(cacheTag).toHaveBeenCalledWith(
            tags.projects(actor),
            tags.activities(actor),
            tags.evaluations(actor),
            tags.badges(actor),
            tags.endorsements(actor),
            tags.follows(actor),
          );
        }
      }
    },
  );

  it("rejects partial, reordered and malformed replies without falling back to individual queries", async () => {
    for (const accounts of [
      [row(USER)],
      [row(ORG), row(USER)],
      [row(USER), row(USER)],
      [row(USER), { ...row(ORG), followers: -1 }],
      [row(USER), { ...row(ORG), badgesAccepted: 1.5 }],
      [row(USER), { ...row(ORG), evaluations: undefined }],
    ]) {
      const fetchMock = respond(accounts);
      await expect(getAccountStats(USER, ORG)).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });
});
