import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountEmailInfo } from "./account-email";

const mocks = vi.hoisted(() => ({
  callOAuthPds: vi.fn(),
  callElevated: vi.fn(),
}));

vi.mock("./config", () => ({ CERTIFIED_PDS_URL: "https://certified.one" }));
vi.mock("./elevated-session", () => ({
  callOAuthPds: (...args: unknown[]) => mocks.callOAuthPds(...args),
}));
vi.mock("./scope", () => ({
  callElevated: (...args: unknown[]) => mocks.callElevated(...args),
}));

const { getAccountEmail, getElevatedAccountEmail } = await import("./account-email");

function makeSession(aud: string, getTokenInfoOverride?: () => Promise<unknown>): OAuthSession {
  return {
    did: "did:plc:user11111111111111111111",
    getTokenInfo:
      getTokenInfoOverride ??
      vi.fn(async () => ({
        aud,
        iss: aud,
        sub: "did:plc:user11111111111111111111",
        scope: "atproto transition:generic account:email",
      })),
  } as unknown as OAuthSession;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getAccountEmail", () => {
  it("marks email as confirmed and trusted only for Certified's HTTPS PDS with emailConfirmed === true", async () => {
    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({
        email: " alice@example.org ",
        emailConfirmed: true,
        handle: "alice.certified.one",
      }),
    );

    const expected: AccountEmailInfo = {
      email: "alice@example.org",
      confirmed: true,
      trustedPds: true,
      handle: "alice.certified.one",
    };
    const session = makeSession("https://certified.one");
    expect(await getAccountEmail(session)).toEqual(expected);
    expect(mocks.callOAuthPds).toHaveBeenCalledWith(session, "com.atproto.server.getSession");
  });

  it("treats missing, false, or non-boolean emailConfirmed as unconfirmed", async () => {
    const session = makeSession("https://certified.one");

    mocks.callOAuthPds.mockResolvedValueOnce(Response.json({ email: "alice@example.org" }));
    expect(await getAccountEmail(session)).toEqual({
      email: "alice@example.org",
      confirmed: false,
      trustedPds: true,
      handle: null,
    });

    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "alice@example.org", emailConfirmed: false }),
    );
    expect(await getAccountEmail(session)).toEqual({
      email: "alice@example.org",
      confirmed: false,
      trustedPds: true,
      handle: null,
    });

    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "alice@example.org", emailConfirmed: "true" }),
    );
    expect(await getAccountEmail(session)).toEqual({
      email: "alice@example.org",
      confirmed: false,
      trustedPds: true,
      handle: null,
    });
  });

  it("marks untrusted PDS origins and non-HTTPS PDS URLs as trustedPds: false even when confirmed", async () => {
    for (const pds of [
      "https://bsky.social",
      "https://certified.one.evil.example",
      "https://certified.one:8443",
      "http://certified.one",
      "not-a-url",
    ]) {
      mocks.callOAuthPds.mockResolvedValueOnce(
        Response.json({ email: "alice@example.org", emailConfirmed: true }),
      );
      expect(await getAccountEmail(makeSession(pds))).toEqual({
        email: "alice@example.org",
        confirmed: true,
        trustedPds: false,
        handle: null,
      });
    }
  });

  it("fails closed to trustedPds: false when token info fails or the response redirected off-origin", async () => {
    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "alice@example.org", emailConfirmed: true }),
    );
    const brokenSession = makeSession("https://certified.one", async () => {
      throw new Error("store unavailable");
    });
    expect(await getAccountEmail(brokenSession)).toEqual({
      email: "alice@example.org",
      confirmed: true,
      trustedPds: false,
      handle: null,
    });

    const redirected = Response.json({ email: "alice@example.org", emailConfirmed: true });
    Object.defineProperty(redirected, "redirected", { value: true });
    Object.defineProperty(redirected, "url", {
      value: "https://evil.example/xrpc/com.atproto.server.getSession",
    });
    mocks.callOAuthPds.mockResolvedValueOnce(redirected);
    expect(await getAccountEmail(makeSession("https://certified.one"))).toEqual({
      email: "alice@example.org",
      confirmed: true,
      trustedPds: false,
      handle: null,
    });
  });

  it("rejects malformed emails and returns null on non-2xx or unreadable responses", async () => {
    const session = makeSession("https://certified.one");

    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "not-an-email", emailConfirmed: true, handle: "alice.certified.one" }),
    );
    expect(await getAccountEmail(session)).toEqual({
      email: null,
      confirmed: false,
      trustedPds: true,
      handle: "alice.certified.one",
    });

    mocks.callOAuthPds.mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));
    expect(await getAccountEmail(session)).toBeNull();

    mocks.callOAuthPds.mockResolvedValueOnce(new Response("not json", { status: 200 }));
    expect(await getAccountEmail(session)).toBeNull();
  });
});

describe("getElevatedAccountEmail", () => {
  const scope = {
    kind: "group" as const,
    callerDid: "did:plc:user11111111111111111111" as const,
    groupDid: "did:plc:group1111111111111111111" as const,
    sessionId: "sess-1",
  };

  it("validates email, strict confirmation, and PDS trust from the elevated response", async () => {
    const response = Response.json({ email: "team@example.org", emailConfirmed: true });
    Object.defineProperty(response, "url", {
      value: "https://certified.one/xrpc/com.atproto.server.getSession",
    });
    mocks.callElevated.mockResolvedValueOnce({ ok: true, response });

    expect(await getElevatedAccountEmail(scope, "fallback")).toEqual({
      ok: true,
      info: {
        email: "team@example.org",
        confirmed: true,
        trustedPds: true,
        handle: null,
      },
    });
  });

  it("propagates elevated failures and rejects malformed JSON", async () => {
    mocks.callElevated.mockResolvedValueOnce({
      ok: false,
      locked: true,
      message: "Unlock to continue.",
    });
    expect(await getElevatedAccountEmail(scope, "fallback")).toEqual({
      ok: false,
      locked: true,
      message: "Unlock to continue.",
    });

    mocks.callElevated.mockResolvedValueOnce({
      ok: true,
      response: new Response("not json", { status: 200 }),
    });
    expect(await getElevatedAccountEmail(scope, "fallback")).toEqual({
      ok: false,
      message: "fallback",
    });
  });
});
