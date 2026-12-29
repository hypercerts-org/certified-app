import { globSync } from "node:fs";
import { buildMalformed } from "@test/malformed";
import { describe, expect, it } from "vitest";
import {
  createPathMatcher,
  getActivityHref,
  getActorHref,
  getActorSegment,
  getBadgeHref,
  getEditUpdateHref,
  getGroupSettingsHref,
  getNewUpdateHref,
  getProjectHref,
  getReceiptHref,
  getSettingsSection,
  getSubjectHref,
  getWorkspaceHref,
  getWorkspaceSection,
  PRIVATE_PATH,
  SETTINGS_PATH,
  WORKSPACE_PATH,
  withScope,
} from "./routes";

const RECORDER_DID = "did:plc:7ffezlhobzihdt3nbazysgvr" as const;

describe("route builders", () => {
  it("formats actor segments, profile hrefs, and workspace/settings routes", () => {
    expect(getActorSegment(RECORDER_DID)).toBe(RECORDER_DID);
    expect(getActorSegment("alice example")).toBe("alice%20example");

    expect(getActorHref("alice.example")).toBe("/alice.example");
    expect(getActorHref({ did: RECORDER_DID, handle: "alice.example" })).toBe("/alice.example");
    expect(getActorHref({ did: RECORDER_DID, handle: null })).toBe(`/${RECORDER_DID}`);

    expect(getWorkspaceHref(RECORDER_DID)).toBe(`/${RECORDER_DID}/workspace`);
    expect(getGroupSettingsHref(RECORDER_DID)).toBe(`/${RECORDER_DID}/settings`);
    expect(withScope("/workspace", "all")).toBe("/workspace");
    expect(withScope("/workspace", "groups")).toBe("/workspace?scope=groups");
    expect(withScope("/workspace", "personal")).toBe("/workspace?scope=personal");
  });

  it("extracts workspace and settings sections and matches subpaths", () => {
    expect(WORKSPACE_PATH.test("/workspace")).toBe(true);
    expect(WORKSPACE_PATH.test(`/${RECORDER_DID}/edit`)).toBe(true);
    expect(WORKSPACE_PATH.test("/explore")).toBe(false);

    expect(getWorkspaceSection(`/${RECORDER_DID}/workspace`)).toBe("");
    expect(getWorkspaceSection(`/${RECORDER_DID}/workspace/projects/123`)).toBe("/projects");

    expect(SETTINGS_PATH.test("/settings/appearance")).toBe(true);
    expect(SETTINGS_PATH.test(`/${RECORDER_DID}/settings`)).toBe(true);
    expect(getSettingsSection("/settings")).toBe("");
    expect(getSettingsSection(`/${RECORDER_DID}/settings/members`)).toBe("/members");

    const underProjects = createPathMatcher("/workspace/projects");
    expect(underProjects("/workspace/projects")).toBe(true);
    expect(underProjects("/workspace/projects/new")).toBe(true);
    expect(underProjects("/workspace/projects-extra")).toBe(false);
  });

  it("builds record and update page URLs", () => {
    const activityUri = `at://${RECORDER_DID}/org.hypercerts.claim.activity/3act` as const;
    expect(getProjectHref({ authorDid: RECORDER_DID, rkey: "3proj" })).toBe(
      `/${RECORDER_DID}/project/3proj`,
    );
    expect(getActivityHref(activityUri)).toBe(`/${RECORDER_DID}/activity/3act`);
    expect(getBadgeHref({ ownerDid: RECORDER_DID, rkey: "3badge" })).toBe(
      `/${RECORDER_DID}/badge/3badge`,
    );
    expect(getNewUpdateHref(RECORDER_DID, activityUri)).toBe(
      `/${RECORDER_DID}/workspace/projects/new-update?subject=${encodeURIComponent(activityUri)}`,
    );
    expect(getEditUpdateHref(RECORDER_DID, "3upd", activityUri)).toBe(
      `/${RECORDER_DID}/workspace/projects/edit-update/3upd?subject=${encodeURIComponent(activityUri)}`,
    );
  });
});

describe("getReceiptHref", () => {
  it("builds a receipt page URL from an AT-URI string or recorderDid + rkey", () => {
    expect(getReceiptHref(`at://${RECORDER_DID}/org.hypercerts.funding.receipt/3abc123`)).toBe(
      `/${RECORDER_DID}/receipt/3abc123`,
    );
    expect(getReceiptHref({ recorderDid: RECORDER_DID, rkey: "3abc123" })).toBe(
      `/${RECORDER_DID}/receipt/3abc123`,
    );
  });
});

describe("getSubjectHref", () => {
  it("resolves project, activity, and funding receipt AT-URIs and returns null for others", () => {
    expect(getSubjectHref(`at://${RECORDER_DID}/org.hypercerts.collection/3proj`)).toBe(
      `/${RECORDER_DID}/project/3proj`,
    );
    expect(getSubjectHref(`at://${RECORDER_DID}/org.hypercerts.claim.activity/3act`)).toBe(
      `/${RECORDER_DID}/activity/3act`,
    );
    expect(getSubjectHref(`at://${RECORDER_DID}/org.hypercerts.funding.receipt/3rec`)).toBe(
      `/${RECORDER_DID}/receipt/3rec`,
    );
    expect(
      getSubjectHref(`at://${RECORDER_DID}/org.hypercerts.context.measurement/3meas`),
    ).toBeNull();
    expect(getSubjectHref(buildMalformed("not-an-at-uri"))).toBeNull();
  });
});

describe("PRIVATE_PATH", () => {
  // The profile group and record pages are public. Anything else added under an
  // account is private until said otherwise, so analytics never learns whose it was.
  const PUBLIC = /^\/(?:$|\(profile\)|(?:activity|badge|project|receipt)\/)/;

  it("matches every page under an account that isn't one of the public ones", () => {
    const pages = globSync("src/app/(site)/[[]actor[]]/**/page.tsx").map((file) =>
      file.replace(/^.*\[actor\]|page\.tsx$/g, ""),
    );
    const isPublic = (page: string) => PUBLIC.test(page);
    expect(pages.some(isPublic)).toBe(true);
    const missed = pages
      .filter((page) => !isPublic(page))
      .filter((page) => !PRIVATE_PATH.test(`/${RECORDER_DID}${page}`));
    expect(missed).toEqual([]);
  });

  it("leaves public pages alone", () => {
    for (const path of ["/", "/explore", "/alice.example", `/${RECORDER_DID}/project/settings`]) {
      expect(PRIVATE_PATH.test(path)).toBe(false);
    }
  });
});
