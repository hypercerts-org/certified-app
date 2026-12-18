import { l } from "@atproto/lex";
import { describe, expect, it } from "vitest";
import { atUri, did, parseInput, rkey, text } from "./action-input";

const INPUT = l.object({ repo: did, subject: atUri, rkey });
const REPO = "did:plc:user11111111111111111111";
const SUBJECT = `at://${REPO}/org.hypercerts.claim.activity/3k2b`;

describe("parseInput", () => {
  it("returns the input when it fits", () => {
    expect(parseInput(INPUT, { repo: REPO, subject: SUBJECT, rkey: "3k2b" })).toEqual({
      repo: REPO,
      subject: SUBJECT,
      rkey: "3k2b",
    });
  });

  it("returns null for what the browser could send instead", () => {
    for (const input of [null, undefined, "x", { repo: REPO, subject: SUBJECT }]) {
      expect(parseInput(INPUT, input)).toBeNull();
    }
    expect(parseInput(INPUT, { repo: REPO, subject: SUBJECT, rkey: ".." })).toBeNull();
  });

  // The lexicon formats allow these; writes take only plc and web DIDs and
  // AT-URIs that name a record by DID.
  it("accepts only the DIDs and AT-URIs this app writes to", () => {
    expect(parseInput(INPUT, { repo: "did:key:z6Mk", subject: SUBJECT, rkey: "a" })).toBeNull();
    for (const subject of ["at://alice.example.com", `at://${REPO}`, `at://${REPO}/app.x.y`]) {
      expect(parseInput(INPUT, { repo: REPO, subject, rkey: "a" })).toBeNull();
    }
  });

  // l.string() would turn a Date or a URL into a string; a server action's
  // arguments can carry those, and only real strings are accepted.
  it("accepts text only when it is a string", () => {
    const TEXT = l.object({ text });
    expect(parseInput(TEXT, { text: "hello" })).toEqual({ text: "hello" });
    for (const value of [new Date(0), new URL("https://example.com"), 1, null]) {
      expect(parseInput(TEXT, { text: value })).toBeNull();
    }
  });
});
