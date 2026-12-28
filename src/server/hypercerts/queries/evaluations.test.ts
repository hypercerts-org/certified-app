import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluationIndexed, getActorEvaluations, getEvaluationCount } from "./evaluations";
import { activityView, actorView, CID, collectionView, evaluationView } from "./test-views";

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

/** An evaluation by Alice of the record at `subject`. */
const evaluation = (rkey: string, subject: string, record: Record<string, unknown> = {}) =>
  evaluationView(
    `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/${rkey}`,
    { subject: { $type: "com.atproto.repo.strongRef", uri: subject, cid: CID }, ...record },
    { profile: { displayName: "Alice" } },
  );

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
            evaluation("e1", ORG_SUBJECT_URI, {
              summary: "Strong stewardship",
              score: { min: "1", max: "5", value: "4" },
              content: [
                { $type: "org.hypercerts.defs#uri", uri: "https://example.org/report.pdf" },
              ],
            }),
            evaluation("e2", PROJECT_URI),
            evaluation("e3", ACTIVITY_URI),
            evaluation("e4", OTHER_URI),
          ],
          cursor: "page-2",
        });
      }
      if (url.pathname.endsWith(".getActors")) {
        expect(url.searchParams.getAll("actors")).toEqual([ORG_DID]);
        return Response.json({
          actors: [actorView(ORG_DID, { organization: { legalName: "Green Org" } })],
        });
      }
      if (url.pathname.endsWith(".listCollections")) {
        return Response.json({
          collections: [
            collectionView(PROJECT_URI, { title: "Watershed Project", type: "project" }),
          ],
        });
      }
      if (url.pathname.endsWith(".listActivities")) {
        return Response.json({
          activities: [activityView(ACTIVITY_URI, { title: "Planting Sprint" })],
        });
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const page = await getActorEvaluations(AUTHOR_DID, "page-1");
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
        .mockResolvedValueOnce(Response.json({ evaluation: evaluationView(evalUri) }))
        .mockResolvedValueOnce(
          Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 }),
        ),
    );
    expect(await evaluationIndexed(evalUri)).toBe(true);
    expect(await evaluationIndexed(evalUri)).toBe(false);
  });
});
