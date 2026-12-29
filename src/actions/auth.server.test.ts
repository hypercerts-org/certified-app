import { beforeEach, describe, expect, it, vi } from "vitest";

class RedirectSignal extends Error {
  constructor(readonly url: string) {
    super(`NEXT_REDIRECT:${url}`);
  }
}

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new RedirectSignal(url);
  }),
  updateTag: vi.fn(),
  endAppSession: vi.fn(),
  clearCachedMemberships: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("@/server/auth/session", () => ({ endAppSession: mocks.endAppSession }));
vi.mock("@/server/groups/cgs-members", () => ({
  clearCachedMemberships: mocks.clearCachedMemberships,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { signOut } = await import("./auth");

async function runSignOut(next?: string): Promise<string> {
  const form = next !== undefined ? new FormData() : undefined;
  if (form && next !== undefined) form.set("next", next);
  try {
    await signOut(form);
  } catch (err) {
    if (err instanceof RedirectSignal) return err.url;
    throw err;
  }
  throw new Error("Expected signOut to redirect");
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.redirect.mockImplementation((url: string): never => {
    throw new RedirectSignal(url);
  });
  mocks.endAppSession.mockResolvedValue({
    did: "did:plc:user11111111111111111111",
    createdAt: "2026-06-15T12:00:00.000Z",
  });
  mocks.clearCachedMemberships.mockResolvedValue(undefined);
});

describe("signOut", () => {
  it("ends the session, forgets memberships, flushes the session tag, and defaults to /welcome", async () => {
    const dest = await runSignOut();

    expect(dest).toBe("/welcome");
    expect(mocks.endAppSession).toHaveBeenCalledExactlyOnceWith({ revokeIfLast: true });
    expect(mocks.clearCachedMemberships).toHaveBeenCalledExactlyOnceWith(
      "did:plc:user11111111111111111111",
    );
    expect(mocks.updateTag).toHaveBeenCalledExactlyOnceWith("session");
  });

  it("skips the memberships when there was no session, but still flushes the tag and redirects", async () => {
    mocks.endAppSession.mockResolvedValueOnce(null);

    expect(await runSignOut()).toBe("/welcome");
    expect(mocks.clearCachedMemberships).not.toHaveBeenCalled();
    expect(mocks.updateTag).toHaveBeenCalledExactlyOnceWith("session");
  });

  // The cookie is cleared first: a Valkey outage must not leave a signed-in page.
  it.each([
    ["ending the session", mocks.endAppSession],
    ["forgetting the memberships", mocks.clearCachedMemberships],
  ])("still redirects and flushes the session tag if %s fails", async (_step, cleanup) => {
    cleanup.mockRejectedValueOnce(new Error("Valkey down"));

    expect(await runSignOut("/explore")).toBe("/explore");
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(
      "[auth] sign-out cleanup failed",
      expect.any(Error),
    );
    expect(mocks.updateTag).toHaveBeenCalledExactlyOnceWith("session");
  });

  it("redirects to safe internal paths when next is provided", async () => {
    expect(await runSignOut("/explore?q=forest")).toBe("/explore?q=forest");
    expect(await runSignOut("/welcome")).toBe("/welcome");
  });

  it("preserves /sign-in and /sign-in?returnTo=<safe> so SignInAgain does not loop", async () => {
    const editPath = "/did:plc:user11111111111111111111/workspace/projects/edit-project/1";
    expect(await runSignOut("/sign-in")).toBe("/sign-in");
    expect(await runSignOut(`/sign-in?returnTo=${encodeURIComponent(editPath)}`)).toBe(
      `/sign-in?returnTo=${encodeURIComponent(editPath)}`,
    );
    expect(await runSignOut(`/sign-in?returnTo=${editPath}`)).toBe(
      `/sign-in?returnTo=${encodeURIComponent(editPath)}`,
    );
  });

  it("unwraps nested /sign-in returnTo targets to prevent sign-in nesting", async () => {
    expect(
      await runSignOut(`/sign-in?returnTo=${encodeURIComponent("/sign-in?returnTo=%2Fworkspace")}`),
    ).toBe("/sign-in?returnTo=%2Fworkspace");
  });

  it.each([
    "//evil.example",
    "https://evil.example/phish",
    "javascript:alert(1)",
    "/\\evil.example",
    "/.//evil.example",
    "/sign-in\\@evil.example",
  ])("blocks open redirect in next: %s", async (malicious) => {
    expect(await runSignOut(malicious)).toBe("/");
  });

  it.each([
    "/sign-in?returnTo=//evil.example",
    "/sign-in?returnTo=https://evil.example",
    "/sign-in?returnTo=/.//evil.example",
    "/sign-in?returnTo=/\\evil.example",
    `/sign-in?returnTo=${encodeURIComponent("/sign-in?returnTo=//evil.example")}`,
  ])("sanitizes poisoned returnTo inside /sign-in next: %s", async (poisoned) => {
    expect(await runSignOut(poisoned)).toBe("/sign-in?returnTo=%2F");
  });
});
