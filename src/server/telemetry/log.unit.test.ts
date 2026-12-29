import { describe, expect, it, vi } from "vitest";
import { logError } from "./log";

function captureLoggedPayload(err: unknown, extra?: Record<string, unknown>) {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  logError("[test] failed", err, extra);
  return logged.mock.lastCall?.[1] as Record<string, unknown> | undefined;
}

describe("logError", () => {
  it("redacts anything shaped like a JWT from a logged message wherever it sits", () => {
    // Made-up tokens: atproto errors can quote DPoP proofs and access tokens.
    expect(captureLoggedPayload(new Error("token eyJhead.eyJbody.sig_-1 rejected"))?.message).toBe(
      "token <jwt> rejected",
    );
    expect(captureLoggedPayload(new Error("BearereyJhead.body.sig"))?.message).toBe("Bearer<jwt>");
    expect(captureLoggedPayload(new Error("eyJeyJhead.body.sig, eyJhead.body.sig"))?.message).toBe(
      "<jwt>, <jwt>",
    );
    expect(captureLoggedPayload(new Error("eyJ.eyJhead.body.sig.more"))?.message).toBe(
      "eyJ.<jwt>.more",
    );
  });

  it("preserves text that only starts like a JWT so messages stay readable", () => {
    for (const message of ["eyJ", "eyJhead", "eyJhead.body", "eyJhead.body.", "eyJhead..sig"]) {
      expect(captureLoggedPayload(new Error(message))?.message).toBe(message);
    }
    expect(captureLoggedPayload(new Error("eyJhead eyJhead.body.sig"))?.message).toBe(
      "eyJhead <jwt>",
    );
  });

  it("handles oversized repeated eyJ prefixes cleanly with and without a trailing JWT suffix", () => {
    // About 512 KB, as an authorization server's error_description or callback state can be.
    const run = "eyJ".repeat(175_000);
    expect(captureLoggedPayload(new Error(run))?.message).toBe(run);
    expect(captureLoggedPayload(new Error(`${run}.body.sig`))?.message).toBe("<jwt>");
  });

  it("omits cause and stack from logged Error objects and forwards extra context", () => {
    const err = new Error("upstream failed", {
      cause: { authorization: "DPoP eyJsecret.payload.sig" },
    });
    const payload = captureLoggedPayload(err, { repo: "did:plc:abc" });
    expect(payload).toEqual({
      name: "Error",
      message: "upstream failed",
      repo: "did:plc:abc",
    });
    expect(payload?.cause).toBeUndefined();
    expect(payload?.stack).toBeUndefined();
  });

  it("formats non-Error thrown values with their typeof and stringified message", () => {
    expect(captureLoggedPayload("Bearer eyJhead.body.sig")).toEqual({
      name: "string",
      message: "Bearer <jwt>",
    });
  });
});
