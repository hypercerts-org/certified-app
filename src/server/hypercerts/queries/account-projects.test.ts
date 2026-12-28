// Portfolio scopes and the project cards shared by Gallery, List and Map.
import { cacheTag } from "next/cache";
import { beforeEach, expect, it, vi } from "vitest";
import { projectHref } from "@/lib/navigation/routes";
import { getBlobText } from "@/server/external/blobs";
import { getPlaceLabel, searchPlaces } from "@/server/external/geocode";
import { callView } from "@/server/external/views-service";
import { tags } from "../cache";
import { isTrustedFundingPlatform, trustedFundingAuthors } from "../views";
import { getAccountProjects } from "./account-projects";
import { CID } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/views-service", () => ({ callView: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => "owner.test" }));
vi.mock("@/server/external/geocode", () => ({ getPlaceLabel: vi.fn(), searchPlaces: vi.fn() }));
vi.mock("@/server/external/blobs", () => ({ getBlobText: vi.fn() }));
beforeEach(() => vi.resetAllMocks());

const me = "did:web:me.test";
const group = "did:web:group.test";
const other = "did:web:other.test";
const personal = { personal: true, group: false };
const grouped = { personal: false, group: true };
const neither = { personal: false, group: false };
const project = (did: string, key: string) => ({
  uri: `at://${did}/org.hypercerts.collection/${key}`,
  did,
  title: key,
  created: did === me ? personal : did === group ? grouped : neither,
  funded: did === other ? personal : neither,
});

it("keeps every scope, owner and point across pages, with only platform DIDs trusted across actors", async () => {
  vi.mocked(getBlobText).mockResolvedValue('{"type":"Point","coordinates":[22,10]}');
  vi.mocked(callView)
    .mockResolvedValueOnce({
      projects: [
        {
          ...project(me, "first"),
          funded: grouped,
          startDate: "2020-03-01T00:00:00.000000Z",
          endDate: "2022-10-10T00:00:00.000000Z",
          location: {
            did: me,
            name: "District, Nairobi, Kenya",
            locationType: "coordinate-decimal",
            value: "-1,36",
          },
          banner: { $type: "org.hypercerts.defs#uri", uri: "https://cdn.test/banner.jpg" },
        },
        { ...project(group, "second"), displayName: "Our group", funded: personal },
      ],
      cursor: "next",
    })
    .mockResolvedValueOnce({
      projects: [
        {
          ...project(other, "last"),
          isOrganization: false,
          avatar: {
            $type: "org.hypercerts.defs#smallImage",
            image: { $type: "blob", ref: { $link: CID }, mimeType: "image/jpeg", size: 105 },
          },
          location: { did: group, name: "A place", locationType: "geojson-point", blobCid: CID },
        },
      ],
    });
  const { entries, hasGroups, truncated } = await getAccountProjects(me, [group, me, group]);
  const trustedRecorders = trustedFundingAuthors(me).filter(isTrustedFundingPlatform);
  expect(trustedRecorders).not.toContain(me);
  expect(vi.mocked(callView).mock.calls).toEqual(
    [undefined, "next"].map((cursor) => [
      "getPortfolio",
      { actors: [me, group], trustedRecorders, limit: 100, cursor },
    ]),
  );
  expect(hasGroups).toBe(true);
  expect(truncated).toBe(false);
  expect(entries.map((e) => e.project.title)).toEqual(["first", "second", "last"]);
  expect(entries[0]).toMatchObject({
    owner: { name: "You", isGroup: false },
    involvement: { created: personal, funded: grouped },
    project: {
      point: { lat: -1, lng: 36 },
      location: "Nairobi, Kenya",
      coverUrl: "https://cdn.test/banner.jpg",
    },
    timeframe: { label: "1 Mar 2020 – 10 Oct 2022" },
  });
  expect(entries[1]).toMatchObject({
    owner: { name: "Our group", isGroup: true },
    involvement: { created: grouped, funded: personal },
  });
  expect(entries[2]).toMatchObject({
    owner: { name: "@owner.test", isGroup: false },
    involvement: { created: neither, funded: personal },
    project: { point: { lat: 10, lng: 22 }, avatarUrl: expect.stringContaining(CID) },
  });
  expect(projectHref(entries[2].project)).toBe(`/${other}/project/last`);
  expect(getBlobText).toHaveBeenCalledWith(group, CID);
  expect(getPlaceLabel).not.toHaveBeenCalled();
  expect(searchPlaces).not.toHaveBeenCalled();
  expect(vi.mocked(cacheTag).mock.calls.flat()).toEqual(
    expect.arrayContaining([tags.projects(me), tags.funding(group), tags.activities(group)]),
  );
});

it("keeps public projects beyond 500 and omits the redundant owner on a single account", async () => {
  vi.mocked(callView).mockImplementation(async (_, { cursor }) => {
    const offset = Number(cursor ?? 0);
    return {
      projects: Array.from({ length: offset === 500 ? 1 : 100 }, (_, i) =>
        project(me, `p${offset + i}`),
      ),
      ...(offset < 500 ? { cursor: String(offset + 100) } : {}),
    };
  });
  const result = await getAccountProjects(me, []);
  expect(result.entries).toHaveLength(501);
  expect(result.entries.at(-1)).toMatchObject({ owner: null, project: { title: "p500" } });
  expect(result.hasGroups).toBe(false);
  expect(result.truncated).toBe(false);
});

it("reports the safety limit and keeps all 1,000 groups in scope without overflowing cache tags", async () => {
  const groups = Array.from({ length: 1000 }, (_, i) => `did:web:g${i}.test`);
  vi.mocked(callView).mockImplementation(async (_, { cursor, actors }) => {
    expect(actors).toEqual([me, ...groups]);
    const index = Number(cursor ?? 0);
    return { projects: [project(me, String(index))], cursor: String(index + 1) };
  });
  const result = await getAccountProjects(me, groups);
  expect(result.truncated).toBe(true);
  expect(result.entries).toHaveLength(100);
  expect(cacheTag).not.toHaveBeenCalled();
});

it("rejects malformed or out-of-scope responses without falling back to another source", async () => {
  for (const row of [
    { ...project(me, "x"), funded: 42 },
    project(group, "x"),
    { ...project(other, "x"), did: me },
  ]) {
    vi.mocked(callView).mockResolvedValueOnce({ projects: [row] });
    await expect(getAccountProjects(me, [])).rejects.toThrow();
  }
});
