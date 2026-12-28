import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  endAppSession: vi.fn(),
  forgetMemberships: vi.fn(),
  updateTag: vi.fn(),
  redirect: vi.fn((to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  }),
  logError: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: mocks.updateTag }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/server/auth/session", () => ({ endAppSession: mocks.endAppSession }));
vi.mock("@/server/groups/cgs-members", () => ({
  forgetMemberships: mocks.forgetMemberships,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { signOut } = await import("./auth");

const ALICE = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";

function formWithNext(next: string): FormData {
  const form = new FormData();
  form.set("next", next);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.endAppSession.mockResolvedValue({ did: ALICE });
  mocks.forgetMemberships.mockResolvedValue(undefined);
});

describe("signOut", () => {
  it("ends the session revoking tokens only if last, forgets memberships, flushes the session tag, and redirects to /welcome", async () => {
    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.endAppSession).toHaveBeenCalledWith({ revokeIfLast: true });
    expect(mocks.forgetMemberships).toHaveBeenCalledWith(ALICE);
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
    expect(mocks.redirect).toHaveBeenCalledWith("/welcome");
  });

  it("skips membership cleanup when no active session existed, but still flushes the session cache and redirects", async () => {
    mocks.endAppSession.mockResolvedValueOnce(null);

    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.forgetMemberships).not.toHaveBeenCalled();
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
    expect(mocks.redirect).toHaveBeenCalledWith("/welcome");
  });

  it("redirects to a valid same-origin next path when provided", async () => {
    await expect(signOut(formWithNext("/explore?tab=projects"))).rejects.toThrow(
      "REDIRECT:/explore?tab=projects",
    );

    expect(mocks.redirect).toHaveBeenCalledWith("/explore?tab=projects");
  });

  // `next` comes from the browser form; an unvalidated redirect would let a
  // phishing link bounce visitors off-site right after signing them out.
  it("rejects open-redirect targets in next by falling back to /", async () => {
    for (const malicious of [
      "https://evil.example/phish",
      "//evil.example/phish",
      "/.//evil.example",
      "/\\evil.example",
    ]) {
      await expect(signOut(formWithNext(malicious))).rejects.toThrow("REDIRECT:/");
      expect(mocks.redirect).toHaveBeenLastCalledWith("/");
    }
  });

  // The session cookie is cleared before Valkey cleanup runs; a Valkey outage
  // must not trap the user in a stale signed-in UI.
  it("still flushes the session tag and redirects when Valkey cleanup throws", async () => {
    mocks.endAppSession.mockRejectedValueOnce(new Error("ECONNREFUSED"));

    await expect(signOut(formWithNext("/explore"))).rejects.toThrow("REDIRECT:/explore");

    expect(mocks.logError).toHaveBeenCalledWith(
      "[auth] sign-out cleanup failed",
      expect.any(Error),
    );
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
    expect(mocks.redirect).toHaveBeenCalledWith("/explore");
  });

  it("still flushes the session tag and redirects when forgetMemberships throws", async () => {
    mocks.forgetMemberships.mockRejectedValueOnce(new Error("Valkey timeout"));

    await expect(signOut()).rejects.toThrow("REDIRECT:/welcome");

    expect(mocks.logError).toHaveBeenCalledWith(
      "[auth] sign-out cleanup failed",
      expect.any(Error),
    );
    expect(mocks.updateTag).toHaveBeenCalledWith("session");
    expect(mocks.redirect).toHaveBeenCalledWith("/welcome");
  });
});
