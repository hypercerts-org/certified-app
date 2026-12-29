import type { OAuthSession } from "@atproto/oauth-client-node";
import { buildMalformed } from "@test/malformed";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  getOAuthSessionWithId: vi.fn(),
  startElevatedSession: vi.fn(),
  endElevatedSession: vi.fn(),
  callElevatedPds: vi.fn(),
  callOAuthPds: vi.fn(),
  callPublicPds: vi.fn(),
  hasElevatedSession: vi.fn(),
  readPdsError: vi.fn(),
  verifyGroupPassword: vi.fn(),
  canEdit: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: (...args: unknown[]) => mocks.updateTag(...args) }));
vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  getOAuthSessionWithId: () => mocks.getOAuthSessionWithId(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/auth/elevated-session", () => ({
  startElevatedSession: (...args: unknown[]) => mocks.startElevatedSession(...args),
  endElevatedSession: (...args: unknown[]) => mocks.endElevatedSession(...args),
  callElevatedPds: (...args: unknown[]) => mocks.callElevatedPds(...args),
  callOAuthPds: (...args: unknown[]) => mocks.callOAuthPds(...args),
  callPublicPds: (...args: unknown[]) => mocks.callPublicPds(...args),
  hasElevatedSession: (...args: unknown[]) => mocks.hasElevatedSession(...args),
  readPdsError: (...args: unknown[]) => mocks.readPdsError(...args),
  verifyGroupPassword: (...args: unknown[]) => mocks.verifyGroupPassword(...args),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  canEdit: (...args: unknown[]) => mocks.canEdit(...args),
}));
vi.mock("@/server/hypercerts/write/index-wait", () => ({ waitForIndex: vi.fn(async () => true) }));
vi.mock("@/server/external/identity", () => ({ resolveHandleFresh: vi.fn(async () => null) }));
vi.mock("@/server/telemetry/analytics", () => ({ trackServerEvent: vi.fn(async () => {}) }));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import {
  confirmAccountEmail,
  confirmPasswordReset,
  getGroupAccountEmail,
  getGroupAccountStatus,
  lockAccountSession,
  requestEmailConfirmation,
  requestEmailUpdate,
  requestPasswordReset,
  unlockAccountSession,
  updateAccountEmail,
  updateGroupAccountHandle,
  updateOwnHandle,
} from "./account";

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz" as const;
const GROUP = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa" as const;
const SESSION = { did: ALICE } as unknown as OAuthSession;
const SESSION_ID = "session-hash-1";
const PERSONAL = { kind: "personal", callerDid: ALICE, sessionId: SESSION_ID };
const GROUP_SCOPE = { ...PERSONAL, kind: "group", groupDid: GROUP };
const UNKNOWN = {
  ok: false,
  message: "We couldn't confirm whether the change succeeded. Reload to check.",
};

const pdsAnswers = (response: Response) =>
  mocks.callElevatedPds.mockResolvedValueOnce({ kind: "ok", response });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.getOAuthSessionWithId.mockResolvedValue({ session: SESSION, sessionId: SESSION_ID });
  mocks.endElevatedSession.mockResolvedValue(undefined);
  mocks.readPdsError.mockResolvedValue("PDS error");
});

describe("account input", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["updateOwnHandle", () => updateOwnHandle("not a handle")],
    ["updateGroupAccountHandle, handle", () => updateGroupAccountHandle(GROUP, "not a handle")],
    [
      "updateGroupAccountHandle, group",
      () => updateGroupAccountHandle(buildMalformed("x"), "team.example"),
    ],
    ["unlockAccountSession, no password", () => unlockAccountSession({ password: "" })],
    [
      "unlockAccountSession, long code",
      () => unlockAccountSession({ password: "secret", authFactorToken: "1".repeat(257) }),
    ],
    ["lockAccountSession, group", () => lockAccountSession(buildMalformed("x"))],
    ["getGroupAccountStatus", () => getGroupAccountStatus(buildMalformed("x"))],
    ["getGroupAccountEmail", () => getGroupAccountEmail(buildMalformed("x"))],
    ["requestEmailUpdate, group", () => requestEmailUpdate(buildMalformed("x"))],
    ["updateAccountEmail", () => updateAccountEmail({ email: "not-an-email" })],
    ["requestEmailConfirmation, group", () => requestEmailConfirmation(buildMalformed("x"))],
    [
      "confirmAccountEmail, no code",
      () => confirmAccountEmail({ email: "new@example.org", token: " " }),
    ],
    ["requestPasswordReset", () => requestPasswordReset("bad-email")],
    [
      "confirmPasswordReset, no code",
      () => confirmPasswordReset({ token: "", password: "long-password" }),
    ],
    [
      "confirmPasswordReset, short password",
      () => confirmPasswordReset({ token: "code", password: "short" }),
    ],
  ])("%s: refuses malformed input before reading the session", async (_name, act) => {
    expect(await act()).toMatchObject({ ok: false });
    expect(mocks.getOAuthSession).not.toHaveBeenCalled();
    expect(mocks.getOAuthSessionWithId).not.toHaveBeenCalled();
  });
});

describe("personal account settings", () => {
  it("guides the user to sign back in when updateOwnHandle hits a missing OAuth scope", async () => {
    mocks.callOAuthPds.mockResolvedValueOnce(new Response(null, { status: 400 }));
    mocks.readPdsError.mockResolvedValueOnce("Missing required scope: transition:generic");

    const res = await updateOwnHandle("alice.certified.one");

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/sign out and sign back in/i);
  });

  it("normalizes the handle on updateOwnHandle and expires actor, identity, handle, and explore tags", async () => {
    mocks.callOAuthPds.mockResolvedValueOnce(new Response(null, { status: 200 }));

    const res = await updateOwnHandle("@Alice.Certified.One");

    expect(res).toEqual({ ok: true });
    expect(mocks.callOAuthPds).toHaveBeenCalledWith(SESSION, "com.atproto.identity.updateHandle", {
      method: "POST",
      body: { handle: "alice.certified.one" },
    });
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `actor:${ALICE}`,
      `identity:${ALICE}`,
      "handle:alice.certified.one",
      "explore",
    ]);
  });

  // The PDS may have changed the handle before it failed: saying "failed" would be wrong.
  it("counts a 5xx answer to a username change as unknown", async () => {
    mocks.callOAuthPds.mockResolvedValueOnce(new Response(null, { status: 502 }));

    expect(await updateOwnHandle("alice.certified.one")).toEqual(UNKNOWN);
    expect(mocks.readPdsError).not.toHaveBeenCalled();
  });

  it("counts a 5xx answer to a password reset as unknown, and a 4xx as the PDS's refusal", async () => {
    const confirm = () => confirmPasswordReset({ token: "123456", password: "new-password-123" });

    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 502 }));
    expect(await requestPasswordReset("alice@example.org")).toEqual(UNKNOWN);
    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 502 }));
    expect(await confirm()).toEqual(UNKNOWN);

    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 400 }));
    expect(await confirm()).toEqual({ ok: false, message: "PDS error" });
  });

  it("forwards personal password reset requests and trimmed confirmation tokens", async () => {
    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await requestPasswordReset("alice@example.org")).toEqual({ ok: true });
    expect(mocks.callPublicPds).toHaveBeenLastCalledWith(
      ALICE,
      "com.atproto.server.requestPasswordReset",
      { email: "alice@example.org" },
    );

    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await confirmPasswordReset({ token: " 123456 ", password: "new-password-123" })).toEqual(
      { ok: true },
    );
    expect(mocks.callPublicPds).toHaveBeenLastCalledWith(
      ALICE,
      "com.atproto.server.resetPassword",
      { token: "123456", password: "new-password-123" },
    );
  });

  it("maps elevated session rate limits and closes personal elevated sessions", async () => {
    mocks.startElevatedSession.mockResolvedValueOnce({ status: "rateLimited" });

    const limited = await unlockAccountSession({ password: "secret" });
    expect(limited).toMatchObject({ ok: true, status: "rateLimited" });
    if (limited.ok) expect(limited.message).toMatch(/too many attempts/i);

    expect(await lockAccountSession()).toEqual({ ok: true });
    expect(mocks.endElevatedSession).toHaveBeenCalledWith({
      kind: "personal",
      callerDid: ALICE,
      sessionId: SESSION_ID,
    });
  });

  it("surfaces locked=true when personal email actions run without an unlocked session", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({ kind: "locked" });

    expect(await requestEmailUpdate()).toMatchObject({ ok: false, locked: true });
  });
});

// One table for both accounts: a wrong scope would change another account's email.
describe.each([
  { account: "personal", groupDid: undefined, scope: PERSONAL },
  { account: "group", groupDid: GROUP, scope: GROUP_SCOPE },
])("email actions of a $account account", ({ groupDid, scope }) => {
  beforeEach(() => mocks.canEdit.mockResolvedValue(true));

  it("asks the PDS to start an email change, and whether it needs a code", async () => {
    pdsAnswers(Response.json({ tokenRequired: true }));
    expect(await requestEmailUpdate(groupDid)).toEqual({ ok: true, tokenRequired: true });

    pdsAnswers(Response.json({ tokenRequired: false }));
    expect(await requestEmailUpdate(groupDid)).toEqual({ ok: true, tokenRequired: false });
    expect(mocks.callElevatedPds).toHaveBeenLastCalledWith(
      scope,
      "com.atproto.server.requestEmailUpdate",
      { method: "POST" },
    );
  });

  it.each<[string, () => Promise<unknown>, string, Record<string, string> | undefined]>([
    [
      "saves the new address with its code",
      () => updateAccountEmail({ email: " new@example.org ", token: " 999 " }, groupDid),
      "com.atproto.server.updateEmail",
      { email: "new@example.org", token: "999" },
    ],
    [
      "saves the new address without a code when none was needed",
      () => updateAccountEmail({ email: "new@example.org" }, groupDid),
      "com.atproto.server.updateEmail",
      { email: "new@example.org" },
    ],
    [
      "asks for a confirmation code",
      () => requestEmailConfirmation(groupDid),
      "com.atproto.server.requestEmailConfirmation",
      undefined,
    ],
    [
      "confirms the address with its code",
      () => confirmAccountEmail({ email: "new@example.org", token: " abc " }, groupDid),
      "com.atproto.server.confirmEmail",
      { email: "new@example.org", token: "abc" },
    ],
  ])("%s", async (_name, act, nsid, body) => {
    pdsAnswers(new Response(null, { status: 200 }));
    expect(await act()).toEqual({ ok: true });
    expect(mocks.callElevatedPds).toHaveBeenCalledExactlyOnceWith(
      scope,
      nsid,
      body ? { method: "POST", body } : { method: "POST" },
    );

    pdsAnswers(new Response(null, { status: 503 }));
    expect(await act()).toEqual(UNKNOWN);
  });
});

describe("group account settings", () => {
  it("denies group management actions when the caller cannot edit the group", async () => {
    mocks.canEdit.mockResolvedValue(false);

    expect(await unlockAccountSession({ password: "secret" }, GROUP)).toMatchObject({ ok: false });
    expect(await updateGroupAccountHandle(GROUP, "team.certified.one")).toMatchObject({
      ok: false,
    });
    expect(await updateAccountEmail({ email: "team@example.org" }, GROUP)).toMatchObject({
      ok: false,
    });
    expect(mocks.startElevatedSession).not.toHaveBeenCalled();
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
  });

  it("refuses empty groupDid instead of falling back to personal scope", async () => {
    expect(await updateGroupAccountHandle(buildMalformed(""), "team.certified.one")).toMatchObject({
      ok: false,
    });
    expect(
      await updateAccountEmail({ email: "team@example.org" }, buildMalformed("")),
    ).toMatchObject({
      ok: false,
    });
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
  });

  it("reads group unlock status and sign-in email for an authorized admin", async () => {
    mocks.canEdit.mockResolvedValue(true);
    mocks.hasElevatedSession.mockResolvedValueOnce(true);
    expect(await getGroupAccountStatus(GROUP)).toEqual({ ok: true, unlocked: true });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: Response.json({ email: "team@example.org", emailConfirmed: false }),
    });
    expect(await getGroupAccountEmail(GROUP)).toEqual({
      ok: true,
      email: "team@example.org",
      emailConfirmed: false,
    });
  });

  it("surfaces locked=true on group handle update when locked, and expires tags when unlocked", async () => {
    mocks.canEdit.mockResolvedValue(true);

    mocks.callElevatedPds.mockResolvedValueOnce({ kind: "locked" });
    expect(await updateGroupAccountHandle(GROUP, "team.certified.one")).toMatchObject({
      ok: false,
      locked: true,
    });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });
    expect(await updateGroupAccountHandle(GROUP, "team.certified.one")).toEqual({ ok: true });
    expect(mocks.callElevatedPds).toHaveBeenLastCalledWith(
      GROUP_SCOPE,
      "com.atproto.identity.updateHandle",
      { method: "POST", body: { handle: "team.certified.one" } },
    );
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `actor:${GROUP}`,
      `identity:${GROUP}`,
      "handle:team.certified.one",
      "explore",
    ]);
  });

  it("detects when a group password reset applied to a different account", async () => {
    mocks.canEdit.mockResolvedValue(true);
    mocks.callPublicPds.mockResolvedValueOnce(new Response(null, { status: 200 }));
    mocks.verifyGroupPassword.mockResolvedValueOnce(false);

    const res = await confirmPasswordReset(
      { token: "123456", password: "new-password-123" },
      GROUP,
    );

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toMatch(/different account/i);
    expect(mocks.callPublicPds).toHaveBeenCalledExactlyOnceWith(
      GROUP,
      "com.atproto.server.resetPassword",
      { token: "123456", password: "new-password-123" },
    );
  });
});
