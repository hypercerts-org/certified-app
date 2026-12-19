import { describe, expect, it } from "vitest";
import {
  GAINFOREST_ISSUER_DID,
  MA_EARTH_ROUND_3_BADGE_URI,
  RESTORLIFE_AWARD_BADGE_URI,
} from "@/lib/network/map-cohorts";
import { didOf } from "../views";
import { buildCohortMatchers, createRegionOnlyTracker } from "./network-map-hydrate";

const CURATED_OWNER = didOf(RESTORLIFE_AWARD_BADGE_URI);
const SPOOFER_DID = "did:plc:spoofer000000000000000000";
const DELEGATE_DID = "did:plc:delegate00000000000000000";
const TRUSTED_DID = "did:plc:trusted000000000000000000";
const AUTHOR_DID = "did:plc:projectauthor000000000000";
const PROJECT_URI = `at://${AUTHOR_DID}/org.hypercerts.collection/proj1`;

describe("buildCohortMatchers", () => {
  it("rejects spoofed curated badge awards from unauthorized issuers", () => {
    const { cohortsForProject } = buildCohortMatchers({
      trustedEvaluatorDids: new Set([TRUSTED_DID]),
      endorsements: [],
      curatedAwards: [
        // Spoofer awarding RestorLife badge whose definition has no allowedIssuers
        {
          responseStatus: "accepted",
          author: { did: SPOOFER_DID },
          badge: { uri: RESTORLIFE_AWARD_BADGE_URI, record: {} },
          record: { subject: { uri: PROJECT_URI } },
        },
        // Spoofer awarding Ma Earth R3 badge whose allowedIssuers excludes them
        {
          responseStatus: "accepted",
          author: { did: SPOOFER_DID },
          badge: {
            uri: MA_EARTH_ROUND_3_BADGE_URI,
            record: { allowedIssuers: [{ did: CURATED_OWNER }] },
          },
          record: { subject: { uri: PROJECT_URI } },
        },
      ],
      gainforestAwards: [],
    });

    expect(cohortsForProject(PROJECT_URI, AUTHOR_DID)).toEqual([]);
  });

  it("accepts curated badges from the definition owner or an explicit allowedIssuer", () => {
    const { cohortsForProject, cohortsForOrg } = buildCohortMatchers({
      trustedEvaluatorDids: new Set([TRUSTED_DID]),
      endorsements: [
        {
          responseStatus: "accepted",
          author: { did: TRUSTED_DID },
          badge: { record: { allowedIssuers: [{ did: TRUSTED_DID }] } },
          record: { subject: { uri: PROJECT_URI } },
        },
        // Rejected endorsement must not grant trusted cohort
        {
          responseStatus: "rejected",
          author: { did: TRUSTED_DID },
          badge: { record: {} },
          record: { subject: { did: "did:plc:rejected0000000000000000" } },
        },
      ],
      curatedAwards: [
        {
          responseStatus: "accepted",
          author: { did: CURATED_OWNER },
          badge: { uri: RESTORLIFE_AWARD_BADGE_URI, record: {} },
          record: { subject: { uri: PROJECT_URI } },
        },
        {
          responseStatus: "unanswered",
          author: { did: DELEGATE_DID },
          badge: {
            uri: MA_EARTH_ROUND_3_BADGE_URI,
            record: { allowedIssuers: [{ did: DELEGATE_DID }] },
          },
          record: { subject: { uri: PROJECT_URI } },
        },
      ],
      gainforestAwards: [
        {
          responseStatus: "accepted",
          author: { did: GAINFOREST_ISSUER_DID },
          badge: { record: {} },
          record: { subject: { did: AUTHOR_DID } },
        },
      ],
    });

    expect(cohortsForProject(PROJECT_URI, AUTHOR_DID)).toEqual([
      "trusted",
      "restorlife",
      "ma-earth-r3",
      "gainforest",
    ]);
    expect(cohortsForOrg(AUTHOR_DID)).toEqual(["trusted", "gainforest"]);
    expect(cohortsForOrg("did:plc:rejected0000000000000000")).toEqual([]);
  });
});

describe("createRegionOnlyTracker", () => {
  it("buckets unpinned records by region, kind, and cohort set", () => {
    const tracker = createRegionOnlyTracker();
    tracker.record("Brazil", "project", ["trusted"]);
    tracker.record("Brazil", "project", ["trusted"]);
    tracker.record("Brazil", "organization", []);
    tracker.record(null, "project", ["trusted"]);

    expect(tracker.finalize()).toEqual([
      { region: "Brazil", kind: "project", cohorts: ["trusted"], count: 2 },
      { region: "Brazil", kind: "organization", cohorts: [], count: 1 },
    ]);
  });
});
