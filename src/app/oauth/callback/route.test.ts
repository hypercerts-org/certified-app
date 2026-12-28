import { type NodeSavedSession, OAuthCallbackError } from "@atproto/oauth-client-node";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  revalidateTag: vi.fn(),
  redirect: vi.fn((to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  }),
  exchangeCode: vi.fn(),
  endAppSession: vi.fn(),
  finishSignInSession: vi.fn(),
  completeSignIn: vi.fn(),
  trackServerEvent: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/auth/oauth-client", () => ({ exchangeCode: mocks.exchangeCode }));
vi.mock("@/server/auth/session", () => ({
  endAppSession: mocks.endAppSession,
  finishSignInSession: mocks.finishSignInSession,
}));
vi.mock("@/server/auth/sign-in-state", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/sign-in-state")>();
  return { ...actual, completeSignIn: mocks.completeSignIn };
});
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: mocks.trackServerEvent }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const NEW_TOKENS = { tokenSet: { access_token: "new-access-token" } } as NodeSavedSession;

function makeRequest(query = "?code=abc&state=state-1&iss=https%3A%2F%2Fpds.example") {
  return new NextRequest(`https://certified.app/oauth/callback${query}`, {
    headers: { "user-agent": "test-browser" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.exchangeCode.mockImplementation(
    async (
      params: URLSearchParams,
      keep: (did: string, tokens: NodeSavedSession, state: string | null) => Promise<void>,
    ) => {
      try {
        await keep(ALICE, NEW_TOKENS, "app-state");
      } catch (err) {
        throw OAuthCallbackError.from(err, params, "app-state");
      }
      return { did: ALICE, state: "app-state" };
    },
  );
  mocks.completeSignIn.mockResolvedValue("/workspace");
  mocks.endAppSession.mockResolvedValue(null);
  mocks.finishSignInSession.mockResolvedValue(undefined);
  mocks.trackServerEvent.mockResolvedValue(undefined);
});

describe("GET /oauth/callback", () => {
  // Without verifying that this browser started the sign-in before touching
  // tokens or sessions, an attacker could send a victim a callback link for
  // the attacker's own sign-in (login CSRF).
  it("rejects callbacks not started in this browser before touching tokens or creating a session", async () => {
    mocks.completeSignIn.mockResolvedValueOnce(null);

    await expect(GET(makeRequest())).rejects.toThrow(
      "REDIRECT:/sign-in/error?reason=failed&returnTo=%2F",
    );

    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.finishSignInSession).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.trackServerEvent).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      "[auth] callback not started in this browser",
      null,
      { did: ALICE },
    );
  });

  // Verifying sign-in state before rotating the prior session and committing
  // tokens + app session together prevents login CSRF, session fixation, and
  // concurrent sign-out revocation races.
  it("verifies browser state, rotates the session ID, commits tokens and app session together, revalidates, tracks sign-in, and redirects", async () => {
    const req = makeRequest();

    await expect(GET(req)).rejects.toThrow("REDIRECT:/workspace");

    expect(mocks.exchangeCode).toHaveBeenCalledWith(req.nextUrl.searchParams, expect.any(Function));
    expect(mocks.completeSignIn).toHaveBeenCalledWith("app-state");
    expect(mocks.endAppSession).toHaveBeenCalledWith({ revokeIfLast: false });
    expect(mocks.finishSignInSession).toHaveBeenCalledWith(ALICE, NEW_TOKENS);
    expect(mocks.completeSignIn.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.endAppSession.mock.invocationCallOrder[0] ?? -1,
    );
    expect(mocks.endAppSession.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.finishSignInSession.mock.invocationCallOrder[0] ?? -1,
    );
    expect(mocks.revalidateTag).toHaveBeenCalledWith("session", { expire: 0 });
    expect(mocks.trackServerEvent).toHaveBeenCalledWith("Sign in", {
      path: "/oauth/callback",
      headers: req.headers,
    });
  });

  it("maps OAuthCallbackError access_denied to reason=denied using returnPathFromState without logging an error", async () => {
    const appState = JSON.stringify({ nonce: "n1", returnTo: "/explore" });
    mocks.exchangeCode.mockRejectedValueOnce(
      OAuthCallbackError.from(
        new Error("User denied"),
        new URLSearchParams({ error: "access_denied" }),
        appState,
      ),
    );

    await expect(GET(makeRequest())).rejects.toThrow(
      "REDIRECT:/sign-in/error?reason=denied&returnTo=%2Fexplore",
    );

    expect(mocks.logError).not.toHaveBeenCalled();
    expect(mocks.finishSignInSession).not.toHaveBeenCalled();
  });

  it("maps other OAuthCallbackError failures to reason=failed using returnPathFromState and logs the error", async () => {
    const appState = JSON.stringify({ nonce: "n1", returnTo: "/settings" });
    mocks.exchangeCode.mockRejectedValueOnce(
      OAuthCallbackError.from(
        new Error("Invalid grant"),
        new URLSearchParams({ error: "invalid_grant" }),
        appState,
      ),
    );

    await expect(GET(makeRequest())).rejects.toThrow(
      "REDIRECT:/sign-in/error?reason=failed&returnTo=%2Fsettings",
    );

    expect(mocks.logError).toHaveBeenCalledWith("[auth] callback failed", expect.any(Error));
    expect(mocks.finishSignInSession).not.toHaveBeenCalled();
  });

  it("falls back to / when a non-OAuthCallbackError occurs or error state holds an unsafe returnTo", async () => {
    mocks.exchangeCode.mockRejectedValueOnce(new Error("Valkey unreachable"));

    await expect(GET(makeRequest())).rejects.toThrow(
      "REDIRECT:/sign-in/error?reason=failed&returnTo=%2F",
    );
    expect(mocks.logError).toHaveBeenCalledWith("[auth] callback failed", expect.any(Error));

    const maliciousState = JSON.stringify({ nonce: "n1", returnTo: "https://evil.example" });
    mocks.exchangeCode.mockRejectedValueOnce(
      OAuthCallbackError.from(
        new Error("Denied"),
        new URLSearchParams({ error: "access_denied" }),
        maliciousState,
      ),
    );

    await expect(GET(makeRequest())).rejects.toThrow(
      "REDIRECT:/sign-in/error?reason=denied&returnTo=%2F",
    );
  });
});
