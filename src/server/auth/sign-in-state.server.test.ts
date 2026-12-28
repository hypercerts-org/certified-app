import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
const saved = vi.hoisted(() => new Map<string, { iss: string; appState?: string }>());
const stateStoreGet = vi.hoisted(() => vi.fn(async (key: string) => saved.get(key)));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      if (opts?.maxAge === 0) jar.delete(name);
      else jar.set(name, value);
    },
  }),
}));

vi.mock("./stores", () => ({
  stateStore: {
    get: stateStoreGet,
    del: async (key: string) => {
      saved.delete(key);
    },
  },
}));

import {
  acceptHandOff,
  beginSignIn,
  completeSignIn,
  pendingReturnTo,
  returnPathFromState,
  verifySignInState,
} from "./sign-in-state";

const CERTIFIED = "https://certified.one";

/** Starts a sign-in at Certified, storing the PAR state as the OAuth client would. */
async function startAtCertified(key: string) {
  saved.set(key, { iss: CERTIFIED, appState: await beginSignIn("/") });
}

describe("sign-in browser binding", () => {
  beforeEach(() => {
    jar.clear();
    saved.clear();
    stateStoreGet.mockClear();
  });

  it("completes a sign-in started in this browser once and clears the binding cookie", async () => {
    const state = await beginSignIn("/explore");

    expect(await completeSignIn(state)).toBe("/explore");
    expect(await completeSignIn(state)).toBeNull();
  });

  it("refuses a callback for a sign-in started in another browser (login CSRF)", async () => {
    const attackers = await beginSignIn("/");
    jar.clear();
    await beginSignIn("/");

    expect(await completeSignIn(attackers)).toBeNull();
  });

  it("refuses a callback without app state", async () => {
    await beginSignIn("/");

    expect(await completeSignIn(null)).toBeNull();
  });

  it("remembers where a sign-in started for hand-off, defaulting to / when absent", async () => {
    await beginSignIn("/settings");
    expect(await pendingReturnTo()).toBe("/settings");

    jar.clear();
    expect(await pendingReturnTo()).toBe("/");
  });

  it("never returns off-site even if the cookie or state carries an external URL", async () => {
    await beginSignIn("/");
    const [cookieName] = [...jar.keys()];
    const forged = { nonce: "n", returnTo: "//evil.example/" };
    jar.set(cookieName, Buffer.from(JSON.stringify(forged)).toString("base64url"));

    expect(await pendingReturnTo()).toBe("/");
    expect(
      returnPathFromState(JSON.stringify({ nonce: "n", returnTo: "https://evil.example" })),
    ).toBe("/");
    expect(returnPathFromState(JSON.stringify({ nonce: "n", returnTo: "/workspace" }))).toBe(
      "/workspace",
    );
  });

  it("accepts Certified's hand-off of a sign-in started in this browser once", async () => {
    await startAtCertified("par-state");

    expect(await acceptHandOff("par-state", CERTIFIED)).toBe(true);
    expect(await acceptHandOff("par-state", CERTIFIED)).toBe(false);
  });

  it("refuses a hand-off link for a sign-in started in another browser (login CSRF)", async () => {
    await startAtCertified("attackers-state");
    jar.clear();
    await startAtCertified("victims-state");

    expect(await acceptHandOff("attackers-state", CERTIFIED)).toBe(false);
  });

  it("refuses a hand-off without state, from another issuer, or for an unknown key", async () => {
    await startAtCertified("par-state");

    expect(await acceptHandOff(null, CERTIFIED)).toBe(false);
    expect(await acceptHandOff("par-state", "https://evil.example")).toBe(false);
    expect(await acceptHandOff("unknown", CERTIFIED)).toBe(false);
  });

  it("refuses a hand-off without a browser cookie before touching Valkey stateStore", async () => {
    await startAtCertified("par-state");
    jar.clear();

    expect(await acceptHandOff("par-state", CERTIFIED)).toBe(false);
    expect(stateStoreGet).not.toHaveBeenCalled();
  });

  it("verifies callback state against the browser cookie without consuming either", async () => {
    await startAtCertified("cb-state");

    expect(await verifySignInState("cb-state")).toBe(true);
    // Neither stateStore nor the binding cookie was consumed so exchangeCode + completeSignIn still succeed.
    expect(saved.has("cb-state")).toBe(true);
    expect(jar.size).toBe(1);
    expect(await verifySignInState("cb-state")).toBe(true);
  });

  it("rejects verifySignInState for wrong browser, unknown key, or missing cookie without reading Valkey", async () => {
    await startAtCertified("attackers-state");
    jar.clear();

    expect(await verifySignInState("attackers-state")).toBe(false);
    expect(stateStoreGet).not.toHaveBeenCalled();
    expect(await verifySignInState(null)).toBe(false);

    await startAtCertified("victims-state");
    expect(await verifySignInState("attackers-state")).toBe(false);
    expect(await verifySignInState("unknown-state")).toBe(false);
    // Attacker's state was not deleted and victim's cookie remains intact.
    expect(saved.has("attackers-state")).toBe(true);
    expect(jar.size).toBe(1);
  });
});
