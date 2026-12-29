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
  finishSignIn,
  getReturnPathFromState,
  readPendingReturnTo,
  startSignIn,
} from "./sign-in-state";

const CERTIFIED = "https://certified.one";

/** Starts a sign-in at Certified, storing the PAR state as the OAuth client would. */
async function startAtCertified(key: string) {
  saved.set(key, { iss: CERTIFIED, appState: await startSignIn("/") });
}

describe("sign-in browser binding", () => {
  beforeEach(() => {
    jar.clear();
    saved.clear();
    stateStoreGet.mockClear();
  });

  it("completes a sign-in started in this browser once and clears the binding cookie", async () => {
    const state = await startSignIn("/explore");

    expect(await finishSignIn(state)).toBe("/explore");
    expect(await finishSignIn(state)).toBeNull();
  });

  it("refuses a callback for a sign-in started in another browser (login CSRF)", async () => {
    const attackers = await startSignIn("/");
    jar.clear();
    await startSignIn("/");

    expect(await finishSignIn(attackers)).toBeNull();
  });

  it("refuses a callback without app state", async () => {
    await startSignIn("/");

    expect(await finishSignIn(null)).toBeNull();
  });

  it("remembers where a sign-in started for hand-off, defaulting to / when absent", async () => {
    await startSignIn("/settings");
    expect(await readPendingReturnTo()).toBe("/settings");

    jar.clear();
    expect(await readPendingReturnTo()).toBe("/");
  });

  it("never returns off-site even if the cookie or state carries an external URL", async () => {
    await startSignIn("/");
    const [cookieName] = [...jar.keys()];
    const forged = { nonce: "n", returnTo: "//evil.example/" };
    jar.set(cookieName, Buffer.from(JSON.stringify(forged)).toString("base64url"));

    expect(await readPendingReturnTo()).toBe("/");
    expect(
      getReturnPathFromState(JSON.stringify({ nonce: "n", returnTo: "https://evil.example" })),
    ).toBe("/");
    expect(getReturnPathFromState(JSON.stringify({ nonce: "n", returnTo: "/workspace" }))).toBe(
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
});
