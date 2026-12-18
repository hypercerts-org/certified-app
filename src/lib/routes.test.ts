import { describe, expect, it } from "vitest";
import { receiptHref, subjectHref } from "./routes";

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
