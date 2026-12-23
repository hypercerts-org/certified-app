import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluationIndexed, getEvaluationCount, listActorEvaluations } from "./evaluations";

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({
  getHandle: async (did: string) =>
    did === "did:plc:author111111111111111111"
      ? "evaluator.example"
      : did === "did:plc:org222222222222222222222"
        ? "green-org.example"
        : null,
  getPdsUrl: async () => "https://pds.example",
}));

afterEach(() => vi.unstubAllGlobals());

const AUTHOR_DID = "did:plc:author111111111111111111";
const ORG_DID = "did:plc:org222222222222222222222";
const PROJECT_URI = `at://${ORG_DID}/org.hypercerts.collection/proj1`;
const ACTIVITY_URI = `at://${ORG_DID}/org.hypercerts.claim.activity/act1`;
const ORG_SUBJECT_URI = `at://${ORG_DID}/app.certified.actor.organization/self`;
const OTHER_URI = `at://${ORG_DID}/org.hypercerts.context.measurement/m1`;

describe("evaluation queries", () => {
  it("counts an account's evaluations in one totalCount read", async () => {
    const requests: URL[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url);
      return Response.json({ evaluations: [], totalCount: 7 });
    });

    expect(await getEvaluationCount(AUTHOR_DID)).toEqual({ value: 7, capped: false });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.pathname).toMatch(/\.listEvaluations$/);
    expect(requests[0]?.searchParams.getAll("authors")).toEqual([AUTHOR_DID]);
    expect(requests[0]?.searchParams.get("includeTotal")).toBe("true");
    expect(requests[0]?.searchParams.get("limit")).toBe("1");
  });

  it("hydrates organization, project, and activity subjects and numeric-string scores", async () => {
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(".listEvaluations")) {
        expect(url.searchParams.get("cursor")).toBe("page-1");
        return Response.json({
          evaluations: [
            {
              uri: `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e1`,
              cid: "bafy1",
              did: AUTHOR_DID,
              author: { did: AUTHOR_DID, profile: { record: { displayName: "Alice" } } },
              record: {
                subject: { uri: ORG_SUBJECT_URI, cid: "bafysub1" },
                summary: "Strong stewardship",
                score: { min: "1", max: "5", value: "4" },
                content: [
                  { $type: "org.hypercerts.defs#uri", uri: "https://example.org/report.pdf" },
                ],
                createdAt: "2026-12-01T00:00:00Z",
              },
              evaluators: [],
            },
            {
              uri: `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e2`,
              cid: "bafy2",
              did: AUTHOR_DID,
              author: { did: AUTHOR_DID, profile: { record: { displayName: "Alice" } } },
              record: {
                subject: { uri: PROJECT_URI, cid: "bafysub2" },
                summary: "Verified milestones",
                createdAt: "2026-11-20T00:00:00Z",
              },
              evaluators: [],
            },
            {
              uri: `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e3`,
              cid: "bafy3",
              did: AUTHOR_DID,
              author: { did: AUTHOR_DID, profile: { record: { displayName: "Alice" } } },
              record: {
                subject: { uri: ACTIVITY_URI, cid: "bafysub3" },
                summary: "Field visit confirmed",
                createdAt: "2026-11-10T00:00:00Z",
              },
              evaluators: [],
            },
            {
              uri: `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e4`,
              cid: "bafy4",
              did: AUTHOR_DID,
              author: { did: AUTHOR_DID, profile: { record: { displayName: "Alice" } } },
              record: {
                subject: { uri: OTHER_URI, cid: "bafysub4" },
                summary: "Methodology check",
                createdAt: "2026-11-01T00:00:00Z",
              },
              evaluators: [],
            },
          ],
          cursor: "page-2",
        });
      }
      if (url.pathname.endsWith(".getActors")) {
        expect(url.searchParams.getAll("actors")).toEqual([ORG_DID]);
        return Response.json({
          actors: [
            {
              did: ORG_DID,
              organization: { record: { legalName: "Green Org" } },
            },
          ],
        });
      }
      if (url.pathname.endsWith(".listCollections")) {
        return Response.json({
          collections: [
            {
              uri: PROJECT_URI,
              cid: "bafyp",
              did: ORG_DID,
              author: { did: ORG_DID },
              record: { title: "Watershed Project", type: "project" },
            },
          ],
        });
      }
      if (url.pathname.endsWith(".listActivities")) {
        return Response.json({
          activities: [
            {
              uri: ACTIVITY_URI,
              cid: "bafya",
              did: ORG_DID,
              author: { did: ORG_DID },
              record: { title: "Planting Sprint" },
            },
          ],
        });
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const page = await listActorEvaluations(AUTHOR_DID, "page-1");
    expect(page.cursor).toBe("page-2");
    expect(page.items).toHaveLength(4);
    expect(page.items[0]).toMatchObject({
      author: { did: AUTHOR_DID, handle: "evaluator.example", displayName: "Alice" },
      score: { min: "1", max: "5", value: "4" },
      summary: "Strong stewardship",
      subject: { title: "Green Org", href: "/green-org.example" },
      files: [{ href: "https://example.org/report.pdf", label: "report.pdf" }],
    });
    expect(page.items[1]?.subject).toEqual({
      title: "Watershed Project",
      href: `/${ORG_DID}/project/proj1`,
    });
    expect(page.items[2]?.subject).toEqual({
      title: "Planting Sprint",
      href: `/${ORG_DID}/activity/act1`,
    });
    expect(page.items[3]?.subject).toBeNull();
  });

  it("checks whether an evaluation URI is still indexed", async () => {
    const evalUri = `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e1`;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ evaluation: { uri: evalUri } }))
        .mockResolvedValueOnce(
          Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 }),
        ),
    );
    expect(await evaluationIndexed(evalUri)).toBe(true);
    expect(await evaluationIndexed(evalUri)).toBe(false);
  });
});
