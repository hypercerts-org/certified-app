import { type NodeSavedSession, OAuthCallbackError } from "@atproto/oauth-client-node";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreUnavailableError } from "@/server/valkey";

class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

const jar = vi.hoisted(() => new Map<string, string>());
const mocks = vi.hoisted(() => ({
  redirect: vi.fn(),
  exchangeCode: vi.fn(),
  finishSignInSession: vi.fn(),
  revalidateTag: vi.fn(),
  trackServerEvent: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      if (opts?.maxAge === 0) jar.delete(name);
      else jar.set(name, value);
    },
  }),
}));
vi.mock("@/server/auth/oauth-client", () => ({ exchangeCode: mocks.exchangeCode }));
vi.mock("@/server/auth/session", () => ({ finishSignInSession: mocks.finishSignInSession }));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: mocks.trackServerEvent }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

import { readPendingReturnTo, startSignIn } from "@/server/auth/sign-in-state";
import { GET } from "./route";

const DID = "did:plc:user11111111111111111111";
const NEW_TOKENS = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;

/** The authorization server approves the sign-in that `appState` belongs to. */
function approved(appState: string) {
  // As exchangeCode does: tokens that can't be kept fail with the app state.
  mocks.exchangeCode.mockImplementation(
    async (
      params: URLSearchParams,
      keep: (did: string, tokens: NodeSavedSession, state: string | null) => Promise<void>,
    ) => {
      try {
        await keep(DID, NEW_TOKENS, appState);
      } catch (err) {
        throw OAuthCallbackError.from(err, params, appState);
      }
    },
  );
}

/** The authorization server answers `error` for that sign-in. */
function refused(error: string, appState: string) {
  mocks.exchangeCode.mockRejectedValue(
    new OAuthCallbackError(new URLSearchParams({ error }), error, appState),
  );
}

const request = () => new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

async function runGet(req = request()): Promise<string> {
  try {
    await GET(req);
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("Expected GET /oauth/callback to redirect");
}

beforeEach(() => {
  vi.resetAllMocks();
  jar.clear();
  mocks.redirect.mockImplementation((url: string): never => {
    throw new RedirectSignal(url);
  });
});

describe("GET /oauth/callback", () => {
  it("stores the sign-in, revalidates the session, tracks it, and returns to where it started", async () => {
    approved(await startSignIn("/workspace"));
    const req = request();

    expect(await runGet(req)).toBe("/workspace");

    expect(mocks.exchangeCode).toHaveBeenCalledWith(req.nextUrl.searchParams, expect.any(Function));
    expect(mocks.finishSignInSession).toHaveBeenCalledExactlyOnceWith(DID, NEW_TOKENS);
    expect(mocks.revalidateTag).toHaveBeenCalledWith("session", { expire: 0 });
    expect(mocks.trackServerEvent).toHaveBeenCalledWith("Sign in", {
      path: "/oauth/callback",
      headers: req.headers,
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  // Otherwise an attacker could send a victim the callback link of the
  // attacker's own sign-in (login CSRF).
  it("rejects a sign-in started in another browser before storing tokens or a session", async () => {
    const attackers = await startSignIn("/settings");
    jar.clear();
    await startSignIn("/workspace");
    approved(attackers);

    expect(await runGet()).toBe("/sign-in/error?reason=failed&returnTo=%2F");

    expect(mocks.finishSignInSession).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(
      "[auth] callback not started in this browser",
      null,
      { did: DID },
    );
  });

  it("says a sign-in was cancelled, also in a tab whose cookie a newer tab has overwritten", async () => {
    const olderTab = await startSignIn("/explore");
    await startSignIn("/settings");
    refused("access_denied", olderTab);

    expect(await runGet()).toBe("/sign-in/error?reason=denied&returnTo=%2Fexplore");

    expect(mocks.logError).not.toHaveBeenCalled();
    expect(mocks.finishSignInSession).not.toHaveBeenCalled();
    // The newer tab can still finish.
    expect(await readPendingReturnTo()).toBe("/settings");
  });

  it("logs any other refusal as failed, returning to where the sign-in started", async () => {
    refused("invalid_grant", await startSignIn("/settings"));

    expect(await runGet()).toBe("/sign-in/error?reason=failed&returnTo=%2Fsettings");
    expect(mocks.logError).toHaveBeenCalledWith("[auth] callback failed", expect.any(Error));
  });

  it("says sign-in is unavailable, without a session, when Valkey can't store it", async () => {
    approved(await startSignIn("/settings"));
    mocks.finishSignInSession.mockRejectedValue(new StoreUnavailableError("valkey down"));

    expect(await runGet()).toBe("/sign-in/error?reason=unavailable&returnTo=%2Fsettings");

    expect(mocks.logError).toHaveBeenCalledWith("[auth] callback failed", expect.any(Error));
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
  });

  it("returns to / when the error carries no app state, or an address off-site", async () => {
    mocks.exchangeCode.mockRejectedValueOnce(new Error("token endpoint 500"));
    expect(await runGet()).toBe("/sign-in/error?reason=failed&returnTo=%2F");
    expect(mocks.logError).toHaveBeenCalledWith("[auth] callback failed", expect.any(Error));

    refused("access_denied", JSON.stringify({ nonce: "n1", returnTo: "https://evil.example" }));
    expect(await runGet()).toBe("/sign-in/error?reason=denied&returnTo=%2F");
  });
});
