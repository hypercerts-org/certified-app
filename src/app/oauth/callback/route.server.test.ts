import { OAuthCallbackError } from "@atproto/oauth-client-node";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { StoreUnavailableError } from "@/server/valkey";

const mocks = vi.hoisted(() => ({
  exchangeCode: vi.fn(),
  createAppSession: vi.fn(),
  endAppSession: vi.fn(),
  replaceOAuthSession: vi.fn(),
  verifySignInState: vi.fn(),
  completeSignIn: vi.fn(),
  pendingReturnTo: vi.fn(),
  revalidateTag: vi.fn(),
  trackServerEvent: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => {} };
});
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("@/server/auth/oauth-client", () => ({ exchangeCode: mocks.exchangeCode }));
vi.mock("@/server/auth/session", () => ({
  createAppSession: mocks.createAppSession,
  endAppSession: mocks.endAppSession,
  replaceOAuthSession: mocks.replaceOAuthSession,
}));
vi.mock("@/server/auth/sign-in-state", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/sign-in-state")>();
  return {
    ...actual,
    verifySignInState: mocks.verifySignInState,
    completeSignIn: mocks.completeSignIn,
    pendingReturnTo: mocks.pendingReturnTo,
  };
});
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: mocks.trackServerEvent }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

const DID = "did:plc:user11111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verifySignInState.mockResolvedValue(true);
  mocks.exchangeCode.mockResolvedValue({
    did: DID,
    state: JSON.stringify({ nonce: "n1", returnTo: "/workspace" }),
  });
  mocks.completeSignIn.mockResolvedValue("/workspace");
  mocks.pendingReturnTo.mockResolvedValue("/workspace");
  mocks.endAppSession.mockResolvedValue(null);
  mocks.createAppSession.mockResolvedValue(undefined);
  mocks.trackServerEvent.mockResolvedValue(undefined);
});

describe("GET /oauth/callback", () => {
  it("rejects a wrong-browser or forged callback BEFORE calling exchangeCode", async () => {
    mocks.verifySignInState.mockResolvedValueOnce(false);
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=stolen-state");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/sign-in/error?reason=failed&returnTo=%2F");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.verifySignInState).toHaveBeenCalledExactlyOnceWith("stolen-state");
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.createAppSession).not.toHaveBeenCalled();
  });

  it("redirects to unavailable when Valkey fails during state verification", async () => {
    mocks.verifySignInState.mockRejectedValueOnce(new StoreUnavailableError("down"));
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "/sign-in/error?reason=unavailable&returnTo=%2Fworkspace",
    );
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.exchangeCode).not.toHaveBeenCalled();
  });

  it("redirects to denied with the state's returnTo when the user cancels at the authorization server", async () => {
    const params = new URLSearchParams({ error: "access_denied", state: "s1" });
    mocks.exchangeCode.mockRejectedValueOnce(
      new OAuthCallbackError(
        params,
        "denied",
        JSON.stringify({ nonce: "n1", returnTo: "/explore" }),
      ),
    );
    const req = new NextRequest(
      "https://certified.app/oauth/callback?error=access_denied&state=s1",
    );

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/sign-in/error?reason=denied&returnTo=%2Fexplore");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("redirects to failed when exchangeCode fails for another reason", async () => {
    mocks.exchangeCode.mockRejectedValueOnce(new Error("token endpoint 500"));
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/sign-in/error?reason=failed&returnTo=%2F");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.createAppSession).not.toHaveBeenCalled();
  });

  it("redirects to failed if completeSignIn detects a cookie mismatch after exchange", async () => {
    mocks.completeSignIn.mockResolvedValueOnce(null);
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/sign-in/error?reason=failed&returnTo=%2F");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.endAppSession).not.toHaveBeenCalled();
    expect(mocks.createAppSession).not.toHaveBeenCalled();
  });

  it("redirects to unavailable instead of 500 when Valkey fails during createAppSession", async () => {
    mocks.createAppSession.mockRejectedValueOnce(new StoreUnavailableError("valkey down"));
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "/sign-in/error?reason=unavailable&returnTo=%2Fworkspace",
    );
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });

  it("redirects to unavailable instead of 500 when Valkey fails during endAppSession", async () => {
    mocks.endAppSession.mockRejectedValueOnce(new StoreUnavailableError("valkey down"));
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "/sign-in/error?reason=unavailable&returnTo=%2Fworkspace",
    );
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.createAppSession).not.toHaveBeenCalled();
  });

  it("rotates the app session, revalidates the session tag, and redirects to returnTo with no-store", async () => {
    const req = new NextRequest("https://certified.app/oauth/callback?code=c1&state=s1");

    const res = await GET(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/workspace");
    expect(res.headers.get("cache-control")).toBe(PRIVATE_NO_STORE_HEADERS["Cache-Control"]);
    expect(mocks.exchangeCode).toHaveBeenCalledWith(
      req.nextUrl.searchParams,
      mocks.replaceOAuthSession,
    );
    expect(mocks.endAppSession).toHaveBeenCalledExactlyOnceWith({ revokeIfLast: false });
    expect(mocks.createAppSession).toHaveBeenCalledExactlyOnceWith(DID);
    expect(mocks.revalidateTag).toHaveBeenCalledTimes(1);
    expect(mocks.trackServerEvent).toHaveBeenCalledTimes(1);
  });
});
