// Cold workspace reads must stay one request regardless of membership count.
import { cacheTag } from "next/cache";
import { afterEach, expect, it, vi } from "vitest";
import { tags } from "@/server/hypercerts/cache";
import { getAccountStats } from "@/server/hypercerts/queries/account-stats";
import { loadFiguresByScope } from "./workspace-overview";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/auth/dal", () => ({}));
vi.mock("@/server/groups/memberships", () => ({}));
vi.mock("@/server/hypercerts/write/repo-reads", () => ({}));
vi.mock("@/server/hypercerts/queries", () => import("@/server/hypercerts/queries/account-stats"));

const user = "did:web:person.test";
const org = "did:web:org.test";
function row(did: string) {
  return {
    did,
    projects: did === user ? 1 : 2,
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
  const fetch = vi.fn(async (_url: URL, _init: RequestInit) => Response.json({ accounts }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([0, 1, 5, 1000])("loads all three scopes for %i organizations with one POST", async (n) => {
  const groups = Array.from({ length: n }, (_, i) => `did:web:org${i}.test`);
  const actors = [user, ...groups];
  const fetch = respond(actors.map(row));
  const { personal, all, groups: organizations } = await loadFiguresByScope(user, groups);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url.pathname).toBe("/xrpc/org.hypercerts.view.getAccountStats");
  expect(init.method).toBe("POST");
  expect(init.body).toBe(JSON.stringify({ actors }));
  expect(personal.map((f) => f.value)).toEqual([1, 3, 423, 7, 509]);
  expect(all.map((f) => f.value)).toEqual([1 + 2 * n, 3, 423, 7, 509]);
  expect(organizations.map((f) => f.value)).toEqual([2, 3, 423, 7, 509].map((v) => v * n));
  expect(personal[0].href).toBe(`/${user}/workspace/projects?scope=personal`);
  expect(all[0].href).toBe(`/${user}/workspace/projects`);
  if (n === 1) expect(organizations[2].href).toBe(`/${groups[0]}/workspace/badges`);
  if (n > 1) {
    expect(organizations[0].href).toBe(`/${user}/workspace/projects?scope=groups`);
    expect(organizations[2].href).toBe(`/${user}/workspace/groups`);
  }
  if (n === 1000) expect(cacheTag).not.toHaveBeenCalled();
  else {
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
});

it("rejects partial, reordered and malformed replies without falling back to individual queries", async () => {
  for (const accounts of [
    [row(user)],
    [row(org), row(user)],
    [row(user), row(user)],
    [row(user), { ...row(org), followers: -1 }],
    [row(user), { ...row(org), badgesAccepted: 1.5 }],
    [row(user), { ...row(org), evaluations: undefined }],
  ]) {
    const fetch = respond(accounts);
    await expect(getAccountStats(user, org)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});
