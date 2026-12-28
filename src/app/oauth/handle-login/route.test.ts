import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  redirect: vi.fn((to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  }),
  acceptHandOff: vi.fn(),
  pendingReturnTo: vi.fn(),
  checkSignInRateLimit: vi.fn(),
  signInUrl: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/auth/sign-in-state", () => ({
  acceptHandOff: mocks.acceptHandOff,
  pendingReturnTo: mocks.pendingReturnTo,
}));
vi.mock("@/server/auth/start-sign-in", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/auth/start-sign-in")>();
  return {
    ...actual,
    checkSignInRateLimit: mocks.checkSignInRateLimit,
    signInUrl: mocks.signInUrl,
  };
});
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET } = await import("./route");

function makeRequest(params: Record<string, string>) {
  const url = new URL("https://certified.app/oauth/handle-login");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new NextRequest(url);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pendingReturnTo.mockResolvedValue("/workspace");
  mocks.acceptHandOff.mockResolvedValue(true);
  mocks.checkSignInRateLimit.mockResolvedValue("ok");
  mocks.signInUrl.mockResolvedValue("https://other-pds.example/oauth/authorize?state=new-state");
});

describe("GET /oauth/handle-login", () => {
  // Anyone can craft a link to /oauth/handle-login?handle=attacker.example;
  // verifying the hand-off first prevents an attacker's PDS from auto-approving
  // a sign-in into the attacker's account (login CSRF).
  it("rejects missing or unmatched hand-off with reason=failed before checking handle or starting sign-in", async () => {
    mocks.acceptHandOff.mockResolvedValueOnce(false);

    await expect(
      GET(
        makeRequest({
          state: "forged-state",
          iss: "https://pds.certified.one",
          handle: "attacker.example",
        }),
      ),
    ).rejects.toThrow("REDIRECT:/sign-in/error?reason=failed&returnTo=%2Fworkspace");

    expect(mocks.acceptHandOff).toHaveBeenCalledWith("forged-state", "https://pds.certified.one");
    expect(mocks.checkSignInRateLimit).not.toHaveBeenCalled();
    expect(mocks.signInUrl).not.toHaveBeenCalled();
  });

  it("maps an acceptHandOff store failure to reason=unavailable without starting sign-in", async () => {
    mocks.acceptHandOff.mockRejectedValueOnce(new Error("Valkey ECONNREFUSED"));

    await expect(
      GET(
        makeRequest({
          state: "state-1",
          iss: "https://pds.certified.one",
          handle: "alice.bsky.social",
        }),
      ),
    ).rejects.toThrow("REDIRECT:/sign-in/error?reason=unavailable&returnTo=%2Fworkspace");

    expect(mocks.logError).toHaveBeenCalledWith("[auth] hand-off check failed", expect.any(Error));
    expect(mocks.checkSignInRateLimit).not.toHaveBeenCalled();
    expect(mocks.signInUrl).not.toHaveBeenCalled();
  });

  it("rejects missing or invalid handles with reason=handle before checking rate limit", async () => {
    for (const badHandle of ["", "not a handle", "singlelabel", "https://alice.example"]) {
      await expect(
        GET(
          makeRequest({
            state: "state-1",
            iss: "https://pds.certified.one",
            handle: badHandle,
          }),
        ),
      ).rejects.toThrow("REDIRECT:/sign-in/error?reason=handle&returnTo=%2Fworkspace");
    }

    expect(mocks.checkSignInRateLimit).not.toHaveBeenCalled();
    expect(mocks.signInUrl).not.toHaveBeenCalled();
  });

  it("redirects with the rate-limit error reason when rate-limited or rate-limit store is unavailable", async () => {
    mocks.checkSignInRateLimit.mockResolvedValueOnce("busy");

    await expect(
      GET(
        makeRequest({
          state: "state-1",
          iss: "https://pds.certified.one",
          handle: "alice.bsky.social",
        }),
      ),
    ).rejects.toThrow("REDIRECT:/sign-in/error?reason=busy&returnTo=%2Fworkspace");

    mocks.checkSignInRateLimit.mockResolvedValueOnce("unavailable");

    await expect(
      GET(
        makeRequest({
          state: "state-1",
          iss: "https://pds.certified.one",
          handle: "alice.bsky.social",
        }),
      ),
    ).rejects.toThrow("REDIRECT:/sign-in/error?reason=unavailable&returnTo=%2Fworkspace");

    expect(mocks.signInUrl).not.toHaveBeenCalled();
  });

  it("normalizes the handle and redirects to signInUrl with the browser's pending returnTo", async () => {
    await expect(
      GET(
        makeRequest({
          state: "state-1",
          iss: "https://pds.certified.one",
          handle: "  @Alice.Bsky.Social ",
        }),
      ),
    ).rejects.toThrow("REDIRECT:https://other-pds.example/oauth/authorize?state=new-state");

    expect(mocks.signInUrl).toHaveBeenCalledWith({ handle: "alice.bsky.social" }, "/workspace");
  });
});
