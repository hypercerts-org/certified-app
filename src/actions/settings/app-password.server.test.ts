import type { OAuthSession } from "@atproto/oauth-client-node";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getOAuthSessionWithId: vi.fn(),
  callElevatedPds: vi.fn(),
  readPdsError: vi.fn(),
}));

vi.mock("@/server/auth/dal", () => ({
  getOAuthSessionWithId: () => mocks.getOAuthSessionWithId(),
}));
vi.mock("@/server/auth/elevated-session", () => ({
  callElevatedPds: (...args: unknown[]) => mocks.callElevatedPds(...args),
  readPdsError: (...args: unknown[]) => mocks.readPdsError(...args),
}));
vi.mock("@/server/groups/cgs-members", () => ({
  canEdit: vi.fn(),
}));
vi.mock("@/server/telemetry/log", () => ({ logError: () => {} }));

import {
  createPersonalAppPassword,
  getPersonalAppPasswords,
  revokePersonalAppPassword,
} from "./app-password";

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const SESSION = { did: ALICE } as unknown as OAuthSession;
const PERSONAL_SCOPE = { kind: "personal", callerDid: ALICE, sessionId: "session-hash-1" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSessionWithId.mockResolvedValue({ session: SESSION, sessionId: "session-hash-1" });
  mocks.readPdsError.mockResolvedValue("PDS error");
});

describe("getPersonalAppPasswords", () => {
  it("returns locked=true when the personal elevated session is locked", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({ kind: "locked" });

    expect(await getPersonalAppPasswords()).toMatchObject({ ok: false, locked: true });
  });

  it("lists existing app passwords when unlocked", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: Response.json({ passwords: [{ name: "Bluesky", createdAt: "2026-01-01" }] }),
    });

    expect(await getPersonalAppPasswords()).toEqual({
      ok: true,
      passwords: [{ name: "Bluesky", createdAt: "2026-01-01" }],
    });
  });
});

describe("createPersonalAppPassword", () => {
  it("enforces trimmed name bounds between 1 and 100 characters before calling the PDS", async () => {
    expect(await createPersonalAppPassword("   ")).toMatchObject({ ok: false });
    expect(await createPersonalAppPassword("a".repeat(101))).toMatchObject({ ok: false });
    expect(await createPersonalAppPassword(7 as unknown as string)).toMatchObject({ ok: false });
    expect(mocks.getOAuthSessionWithId).not.toHaveBeenCalled();
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
  });

  it("trims the name and returns the created app password", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: Response.json({ name: "CLI", password: "abcd-efgh", createdAt: "2026-01-01" }),
    });

    expect(await createPersonalAppPassword(" CLI ")).toEqual({
      ok: true,
      created: { name: "CLI", password: "abcd-efgh", createdAt: "2026-01-01" },
    });
    expect(mocks.callElevatedPds).toHaveBeenCalledWith(
      PERSONAL_SCOPE,
      "com.atproto.server.createAppPassword",
      { method: "POST", body: { name: "CLI" } },
    );
  });

  it("returns locked=true when creating an app password without an unlocked session", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({ kind: "locked" });

    expect(await createPersonalAppPassword("CLI")).toMatchObject({ ok: false, locked: true });
  });
});

describe("revokePersonalAppPassword", () => {
  it("rejects an empty name before calling the PDS", async () => {
    expect(await revokePersonalAppPassword("")).toMatchObject({ ok: false });
    expect(mocks.getOAuthSessionWithId).not.toHaveBeenCalled();
    expect(mocks.callElevatedPds).not.toHaveBeenCalled();
  });

  it("revokes an app password by name when unlocked", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({
      kind: "ok",
      response: new Response(null, { status: 200 }),
    });

    expect(await revokePersonalAppPassword("CLI")).toEqual({ ok: true });
    expect(mocks.callElevatedPds).toHaveBeenCalledWith(
      PERSONAL_SCOPE,
      "com.atproto.server.revokeAppPassword",
      { method: "POST", body: { name: "CLI" } },
    );
  });

  it("returns locked=true when revoking without an unlocked session", async () => {
    mocks.callElevatedPds.mockResolvedValueOnce({ kind: "locked" });

    expect(await revokePersonalAppPassword("CLI")).toMatchObject({ ok: false, locked: true });
  });
});
