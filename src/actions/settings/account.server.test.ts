import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSession: vi.fn<() => Promise<OAuthSession | null>>(),
  getOAuthSessionWithId: vi.fn(),
  establishElevatedSession: vi.fn(),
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
  establishElevatedSession: (...args: unknown[]) => mocks.establishElevatedSession(...args),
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

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const GROUP = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const SESSION = { did: ALICE } as unknown as OAuthSession;
const SESSION_ID = "session-hash-1";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue(SESSION);
  mocks.getOAuthSessionWithId.mockResolvedValue({ session: SESSION, sessionId: SESSION_ID });
  mocks.endElevatedSession.mockResolvedValue(undefined);
  mocks.readPdsError.mockResolvedValue("PDS error");
});

describe("personal account settings", () => {
  it("rejects an invalid handle before calling the PDS", async () => {
    expect(await updateOwnHandle("not a handle")).toMatchObject({ ok: false });
    expect(mocks.callOAuthPds).not.toHaveBeenCalled();
  });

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

  it("validates personal password reset inputs before calling the PDS", async () => {
    expect(await requestPasswordReset("bad-email")).toMatchObject({ ok: false });
    expect(await confirmPasswordReset({ token: "", password: "long-password" })).toMatchObject({
      ok: false,
    });
    expect(await confirmPasswordReset({ token: "code", password: "short" })).toMatchObject({
      ok: false,
    });
    expect(mocks.callPublicPds).not.toHaveBeenCalled();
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
    mocks.establishElevatedSession.mockResolvedValueOnce({ status: "rateLimited" });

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

  it("completes personal email update and confirmation actions once unlocked", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: Response.json({ tokenRequired: true }),
    });
    expect(await requestEmailUpdate()).toEqual({ ok: true, tokenRequired: true });

    expect(await updateAccountEmail({ email: "not-an-email" })).toMatchObject({ ok: false });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });
    expect(await updateAccountEmail({ email: "new@example.org", token: "999" })).toEqual({
      ok: true,
    });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });
    expect(await requestEmailConfirmation()).toEqual({ ok: true });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });
    expect(await confirmAccountEmail({ email: "new@example.org", token: "abc" })).toEqual({
      ok: true,
    });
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
    expect(mocks.establishElevatedSession).not.toHaveBeenCalled();
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
  });

  it("refuses empty groupDid instead of falling back to personal scope", async () => {
    expect(await updateGroupAccountHandle("", "team.certified.one")).toMatchObject({ ok: false });
    expect(await updateAccountEmail({ email: "team@example.org" }, "")).toMatchObject({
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
    expect(mocks.updateTag.mock.calls.flat()).toEqual([
      `actor:${GROUP}`,
      `identity:${GROUP}`,
      "handle:team.certified.one",
      "explore",
    ]);
  });

  it("runs group email update and confirmation via the group's elevated session", async () => {
    mocks.canEdit.mockResolvedValue(true);

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: Response.json({ tokenRequired: false }),
    });
    expect(await requestEmailUpdate(GROUP)).toEqual({ ok: true, tokenRequired: false });

    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });
    expect(await confirmAccountEmail({ email: "team@example.org", token: "111" }, GROUP)).toEqual({
      ok: true,
    });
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
  });
});
