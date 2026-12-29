import { cacheTag } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getProjectHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { getBlobText } from "@/server/external/blobs";
import { getPlaceLabel, searchPlaces } from "@/server/external/geocode";
import { signImageProxyUrl } from "@/server/external/image-proxy";
import { callView } from "@/server/external/views-service";
import { tags } from "../cache";
import { getTrustedFundingAuthors, isTrustedFundingPlatform } from "../views";
import { getAccountProjects } from "./account-projects";
import { CID } from "./test-views";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/views-service", () => ({ callView: vi.fn() }));
vi.mock("@/server/external/identity", () => ({ getHandle: async () => "owner.test" }));
vi.mock("@/server/external/geocode", () => ({ getPlaceLabel: vi.fn(), searchPlaces: vi.fn() }));
vi.mock("@/server/external/blobs", () => ({ getBlobText: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("IMAGE_PROXY_SECRET", "account-projects-test-secret-32b");
});

const ME = "did:web:me.test" as const;
const GROUP = "did:web:group.test" as const;
const OTHER = "did:web:other.test" as const;
const PERSONAL = { personal: true, group: false };
const GROUPED = { personal: false, group: true };
const NEITHER = { personal: false, group: false };

const project = (did: Did, key: string) => ({
  uri: `at://${did}/org.hypercerts.collection/${key}`,
  did,
  title: key,
  created: did === ME ? PERSONAL : did === GROUP ? GROUPED : NEITHER,
  funded: did === OTHER ? PERSONAL : NEITHER,
});

describe("getAccountProjects", () => {
  it("keeps every scope, owner and point across pages, with only platform DIDs trusted across actors", async () => {
    vi.mocked(getBlobText).mockResolvedValue('{"type":"Point","coordinates":[22,10]}');
    vi.mocked(callView)
      .mockResolvedValueOnce({
        projects: [
          {
            ...project(ME, "first"),
            funded: GROUPED,
            startDate: "2020-03-01T00:00:00.000000Z",
            endDate: "2022-10-10T00:00:00.000000Z",
            location: {
              did: ME,
              name: "District, Nairobi, Kenya",
              locationType: "coordinate-decimal",
              value: "-1,36",
            },
            banner: { $type: "org.hypercerts.defs#uri", uri: "https://cdn.test/banner.jpg" },
          },
          { ...project(GROUP, "second"), displayName: "Our group", funded: PERSONAL },
        ],
        cursor: "next",
      })
      .mockResolvedValueOnce({
        projects: [
          {
            ...project(OTHER, "last"),
            isOrganization: false,
            avatar: {
              $type: "org.hypercerts.defs#smallImage",
              image: { $type: "blob", ref: { $link: CID }, mimeType: "image/jpeg", size: 105 },
            },
            location: { did: GROUP, name: "A place", locationType: "geojson-point", blobCid: CID },
          },
        ],
      });

    const { entries, hasGroups, truncated } = await getAccountProjects(ME, [GROUP, ME, GROUP]);
    const trustedRecorders = getTrustedFundingAuthors(ME).filter(isTrustedFundingPlatform);
    expect(trustedRecorders).not.toContain(ME);
    expect(vi.mocked(callView).mock.calls).toEqual(
      [undefined, "next"].map((cursor) => [
        "getPortfolio",
        { actors: [ME, GROUP], trustedRecorders, limit: 100, cursor },
      ]),
    );
    expect(hasGroups).toBe(true);
    expect(truncated).toBe(false);
    expect(entries.map((entry) => entry.project.title)).toEqual(["first", "second", "last"]);
    expect(entries[0]).toMatchObject({
      owner: { name: "You", isGroup: false },
      involvement: { created: PERSONAL, funded: GROUPED },
      project: {
        point: { lat: -1, lng: 36 },
        location: "Nairobi, Kenya",
        coverUrl: signImageProxyUrl("https://cdn.test/banner.jpg"),
      },
      timeframe: { label: "1 Mar 2020 – 10 Oct 2022" },
    });
    expect(entries[1]).toMatchObject({
      owner: { name: "Our group", isGroup: true },
      involvement: { created: GROUPED, funded: PERSONAL },
    });
    expect(entries[2]).toMatchObject({
      owner: { name: "@owner.test", isGroup: false },
      involvement: { created: NEITHER, funded: PERSONAL },
      project: { point: { lat: 10, lng: 22 }, avatarUrl: expect.stringContaining(CID) },
    });
    expect(getProjectHref(entries[2].project)).toBe(`/${OTHER}/project/last`);
    expect(getBlobText).toHaveBeenCalledWith(GROUP, CID);
    expect(getPlaceLabel).not.toHaveBeenCalled();
    expect(searchPlaces).not.toHaveBeenCalled();
    expect(vi.mocked(cacheTag).mock.calls.flat()).toEqual(
      expect.arrayContaining([tags.projects(ME), tags.funding(GROUP), tags.activities(GROUP)]),
    );
  });

  it("keeps public projects beyond 500 and omits the redundant owner on a single account", async () => {
    vi.mocked(callView).mockImplementation(async (_, { cursor }) => {
      const offset = Number(cursor ?? 0);
      return {
        projects: Array.from({ length: offset === 500 ? 1 : 100 }, (_, i) =>
          project(ME, `p${offset + i}`),
        ),
        ...(offset < 500 ? { cursor: String(offset + 100) } : {}),
      };
    });

    const result = await getAccountProjects(ME, []);
    expect(result.entries).toHaveLength(501);
    expect(result.entries.at(-1)).toMatchObject({ owner: null, project: { title: "p500" } });
    expect(result.hasGroups).toBe(false);
    expect(result.truncated).toBe(false);
  });

  it("reports the safety limit and keeps all 1,000 groups in scope without overflowing cache tags", async () => {
    const groups = Array.from({ length: 1000 }, (_, i): Did => `did:web:g${i}.test`);
    vi.mocked(callView).mockImplementation(async (_, { cursor, actors }) => {
      expect(actors).toEqual([ME, ...groups]);
      const index = Number(cursor ?? 0);
      return { projects: [project(ME, String(index))], cursor: String(index + 1) };
    });

    const result = await getAccountProjects(ME, groups);
    expect(result.truncated).toBe(true);
    expect(result.entries).toHaveLength(100);
    expect(cacheTag).not.toHaveBeenCalled();
  });

  it("rejects malformed or out-of-scope responses without falling back to another source", async () => {
    for (const row of [
      { ...project(ME, "x"), funded: 42 },
      project(GROUP, "x"),
      { ...project(OTHER, "x"), did: ME },
    ]) {
      vi.mocked(callView).mockResolvedValueOnce({ projects: [row] });
      await expect(getAccountProjects(ME, [])).rejects.toThrow();
    }
  });
});
