import { afterEach, describe, expect, it, vi } from "vitest";

const OWNER = "did:plc:owner11111111111111111111";
const PARTNER = "did:plc:partner111111111111111111";
const PROJECT_URI = `at://${OWNER}/org.hypercerts.collection/proj1`;
const GOOD_URI = `at://${OWNER}/org.hypercerts.claim.activity/good`;
const ODD_URI = `at://${PARTNER}/org.hypercerts.claim.activity/odd`;

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/server/external/identity", () => ({
  getHandle: async () => null,
  getPdsUrl: async () => "https://pds.example",
}));
vi.mock("./work", () => ({
  getProjectRecord: async (uri: string) => ({
    uri,
    title: "Mangrove restoration",
    activityUris: [GOOD_URI, ODD_URI],
    createdAt: null,
    createdAtIso: null,
  }),
  resolveRecordTitles: async () => new Map(),
}));

const { getTimeline } = await import("./timeline");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function activity(uri: string, did: string, record: Record<string, unknown>) {
  return { uri, cid: "bafyactivity", did, author: { did }, record, indexedAt: "" };
}

/** The API, answering the project's activities with `odd` beside a well-formed one. */
function stubApi(odd: Record<string, unknown>) {
  const good = { title: "Planting", createdAt: "2026-11-01T00:00:00Z" };
  vi.stubGlobal("fetch", async (url: URL) => {
    const method = url.pathname.split("/").pop();
    if (method === "org.hypercerts.claim.listActivities") {
      return Response.json({
        activities: [activity(GOOD_URI, OWNER, good), activity(ODD_URI, PARTNER, odd)],
      });
    }
    const empty: Record<string, string> = {
      "org.hypercerts.context.listEvaluations": "evaluations",
      "org.hypercerts.context.listMeasurements": "measurements",
      "org.hypercerts.context.listAttachments": "attachments",
      "app.certified.badge.listBadgeAwards": "badgeAwards",
      "org.hypercerts.funding.listReceipts": "receipts",
    };
    return Response.json({ [empty[method ?? ""]]: [] });
  });
}

const activitiesOf = (items: Awaited<ReturnType<typeof getTimeline>>) =>
  items.flatMap((item) => (item.kind === "activity" ? [[item.key, item.time]] : []));

// Records are read without validation (./client), and a project lists
// activities other accounts publish: one of them must not take the project's
// page down for every visitor.
describe("getTimeline with a malformed listed activity", () => {
  it("shows an activity whose createdAt is not a string, undated", async () => {
    stubApi({ title: "Odd date", createdAt: { toString: 1 } });

    const items = await getTimeline(PROJECT_URI);

    expect(activitiesOf(items)).toEqual([
      [GOOD_URI, Date.parse("2026-11-01T00:00:00Z")],
      [ODD_URI, 0],
    ]);
  });

  it("leaves out, and logs, an activity it can't read, and keeps the rest", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    stubApi({ title: "Odd image", image: { image: { ref: { toString: 1 } } } });

    const items = await getTimeline(PROJECT_URI);

    expect(activitiesOf(items)).toEqual([[GOOD_URI, Date.parse("2026-11-01T00:00:00Z")]]);
    expect(items.some((item) => item.kind === "projectCreated")).toBe(true);
    expect(logged).toHaveBeenCalledWith(
      "[timeline] skipping malformed activity",
      expect.objectContaining({ name: "TypeError", uri: ODD_URI }),
    );
  });
});
