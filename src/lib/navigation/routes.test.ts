import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRIVATE_PATH, receiptHref, subjectHref } from "./routes";

const RECORDER_DID = "did:plc:7ffezlhobzihdt3nbazysgvr";

describe("receiptHref", () => {
  it("builds a receipt page URL from an AT-URI string or recorderDid + rkey", () => {
    expect(receiptHref(`at://${RECORDER_DID}/org.hypercerts.funding.receipt/3abc123`)).toBe(
      `/${RECORDER_DID}/receipt/3abc123`,
    );
    expect(receiptHref({ recorderDid: RECORDER_DID, rkey: "3abc123" })).toBe(
      `/${RECORDER_DID}/receipt/3abc123`,
    );
  });
});

describe("subjectHref", () => {
  it("resolves project, activity, and funding receipt AT-URIs and returns null for others", () => {
    expect(subjectHref(`at://${RECORDER_DID}/org.hypercerts.collection/3proj`)).toBe(
      `/${RECORDER_DID}/project/3proj`,
    );
    expect(subjectHref(`at://${RECORDER_DID}/org.hypercerts.claim.activity/3act`)).toBe(
      `/${RECORDER_DID}/activity/3act`,
    );
    expect(subjectHref(`at://${RECORDER_DID}/org.hypercerts.funding.receipt/3rec`)).toBe(
      `/${RECORDER_DID}/receipt/3rec`,
    );
    expect(subjectHref(`at://${RECORDER_DID}/org.hypercerts.context.measurement/3meas`)).toBeNull();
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
