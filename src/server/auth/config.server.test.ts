import { afterEach, describe, expect, it, vi } from "vitest";
import { getOAuthMode } from "./config";

/** Only what `env` names is set, wherever the tests run. */
function modeWith(env: Record<string, string>) {
  for (const name of ["PUBLIC_URL", "VERCEL_ENV", "VERCEL_BRANCH_URL", "RAILWAY_PUBLIC_DOMAIN"]) {
    vi.stubEnv(name, env[name]);
  }
  vi.stubEnv("NODE_ENV", env.NODE_ENV ?? "production");
  return getOAuthMode();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// The address is part of the OAuth client's identity: a wrong one signs nobody in.
describe("getOAuthMode", () => {
  const preview = { VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "branch.vercel.app" };

  it.each([
    ["PUBLIC_URL first", { PUBLIC_URL: "https://certified.app/", ...preview }, "certified.app"],
    ["a Vercel preview's branch address", preview, "branch.vercel.app"],
    ["the Railway domain", { RAILWAY_PUBLIC_DOMAIN: "app.up.railway.app" }, "app.up.railway.app"],
  ])("uses %s", (_, env, host) => {
    expect(modeWith(env)).toEqual({ kind: "web", publicUrl: `https://${host}` });
  });

  it("refuses production without an address of its own, a Vercel production build included", () => {
    expect(() => modeWith({})).toThrow("PUBLIC_URL");
    expect(() => modeWith({ ...preview, VERCEL_ENV: "production" })).toThrow("PUBLIC_URL");
  });

  it("signs in over loopback in development, on the port of PUBLIC_URL", () => {
    expect(modeWith({ NODE_ENV: "development", PUBLIC_URL: "http://127.0.0.1:3100" })).toEqual({
      kind: "loopback",
      redirectUri: "http://127.0.0.1:3100/oauth/callback",
    });
  });
});
