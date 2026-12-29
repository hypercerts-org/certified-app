import { describe, expect, it, vi } from "vitest";
import { getActorEvaluations, isEvaluationIndexed } from "./evaluations";
import {
  buildActivityView,
  buildActorView,
  buildCollectionView,
  buildEvaluationView,
  CID,
} from "./test-views";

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

const AUTHOR_DID = "did:plc:author111111111111111111";
const ORG_DID = "did:plc:org222222222222222222222";
const PROJECT_URI = `at://${ORG_DID}/org.hypercerts.collection/proj1`;
const ACTIVITY_URI = `at://${ORG_DID}/org.hypercerts.claim.activity/act1`;
const ORG_SUBJECT_URI = `at://${ORG_DID}/app.certified.actor.organization/self`;
const OTHER_URI = `at://${ORG_DID}/org.hypercerts.context.measurement/m1`;

const evaluation = (rkey: string, subject: string, record: Record<string, unknown> = {}) =>
  buildEvaluationView(
    `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/${rkey}`,
    { subject: { $type: "com.atproto.repo.strongRef", uri: subject, cid: CID }, ...record },
    { profile: { displayName: "Alice" } },
  );

describe("getActorEvaluations", () => {
  it("hydrates organization, project, and activity subjects, numeric-string scores, files, and cursor", async () => {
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
          actors: [buildActorView(ORG_DID, { organization: { legalName: "Green Org" } })],
        });
      }
      if (url.pathname.endsWith(".listCollections")) {
        return Response.json({
          collections: [
            buildCollectionView(PROJECT_URI, { title: "Watershed Project", type: "project" }),
          ],
        });
      }
      if (url.pathname.endsWith(".listActivities")) {
        return Response.json({
          activities: [buildActivityView(ACTIVITY_URI, { title: "Planting Sprint" })],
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
});

it("tells whether an evaluation is still indexed", async () => {
  const uri = `at://${AUTHOR_DID}/org.hypercerts.context.evaluation/e1`;
  vi.stubGlobal("fetch", async () => Response.json({ evaluation: buildEvaluationView(uri) }));
  expect(await isEvaluationIndexed(uri)).toBe(true);

  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "RecordNotFound", message: "missing" }, { status: 400 }),
  );
  expect(await isEvaluationIndexed(uri)).toBe(false);
});
