import { afterEach, expect, it, vi } from "vitest";
import { logError } from "./log";

function loggedMessage(message: string): unknown {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  logError("[test] failed", new Error(message));
  return logged.mock.lastCall?.[1]?.message;
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("removes anything shaped like a JWT from a logged message, wherever it sits", () => {
  // Made-up tokens: atproto errors can quote DPoP proofs and access tokens.
  expect(loggedMessage("token eyJhead.eyJbody.sig_-1 rejected")).toBe("token <jwt> rejected");
  expect(loggedMessage("BearereyJhead.body.sig")).toBe("Bearer<jwt>");
  expect(loggedMessage("eyJeyJhead.body.sig, eyJhead.body.sig")).toBe("<jwt>, <jwt>");
  expect(loggedMessage("eyJ.eyJhead.body.sig.more")).toBe("eyJ.<jwt>.more");
});

it("keeps text that only starts like a JWT, so messages stay readable", () => {
  for (const message of ["eyJ", "eyJhead", "eyJhead.body", "eyJhead.body.", "eyJhead..sig"]) {
    expect(loggedMessage(message)).toBe(message);
  }
  expect(loggedMessage("eyJhead eyJhead.body.sig")).toBe("eyJhead <jwt>");
});

it("reads a long run of eyJ once, so a message from a remote server cannot stall this one", () => {
  // About 512 KB, as an authorization server's error_description or a callback's
  // state can be. Retrying the match from every "eyJ" took time that grew with
  // the square of the length and blocked every other request meanwhile.
  const run = "eyJ".repeat(175_000);
  const start = performance.now();
  expect(loggedMessage(run)).toBe(run);
  expect(loggedMessage(`${run}.body.sig`)).toBe("<jwt>");
  expect(performance.now() - start).toBeLessThan(1000);
});
