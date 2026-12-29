import type { OAuthSession } from "@atproto/oauth-client-node";
import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Membership } from "@/server/groups/cgs-members";

class MockSessionUnavailableError extends Error {}

const mocks = {
  signOut: vi.fn(),
  getUser: vi.fn<() => Promise<{ did: string } | null>>(),
  readOAuthSession: vi.fn<() => Promise<OAuthSession | "expired" | null>>(),
  getDid: vi.fn<(handle: string) => Promise<string | null>>(),
  getMemberships: vi.fn<() => Promise<Membership[] | "expired" | null>>(),
  logError: vi.fn(),
};

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: () => {},
}));
vi.mock("@/actions/auth", () => ({
  signOut: (...args: unknown[]) => mocks.signOut(...args),
}));
vi.mock("@/server/auth/dal", () => ({
  getUser: () => mocks.getUser(),
  readOAuthSession: () => mocks.readOAuthSession(),
  SessionUnavailableError: MockSessionUnavailableError,
}));
vi.mock("@/server/external/identity", () => ({
  getDid: (handle: string) => mocks.getDid(handle),
}));
vi.mock("@/server/groups/memberships", () => ({
  getMemberships: () => mocks.getMemberships(),
}));
vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

vi.resetModules();
const {
  groupSettingsLayoutAccess,
  getPersonalSettingsLayoutAccess,
  requireGroupPage,
  requireGroupSettings,
  requirePersonalPage,
  requirePersonalSettings,
  resolveGroupParam,
  SettingsAccessFallback,
} = await import("./settings-access");

const USER = "did:plc:user11111111111111111111";
const GROUP = "did:plc:org111111111111111111111";
const OTHER_GROUP = "did:plc:org222222222222222222222";
const FAKE_SESSION = { did: USER } as unknown as OAuthSession;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ did: USER });
  mocks.readOAuthSession.mockResolvedValue(FAKE_SESSION);
  mocks.getDid.mockResolvedValue(GROUP);
  mocks.getMemberships.mockResolvedValue([{ groupDid: GROUP, role: "owner" }]);
});

// Resolving a handle reaches DNS, the handle's own domain and a DID directory,
// and failures aren't cached, so a URL anyone can type must not trigger it.
describe("resolveGroupParam", () => {
  it("sends a signed-out visitor to sign-in before looking the handle up", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    await expect(resolveGroupParam("acme.example.com", "/appearance")).rejects.toThrow(
      `redirect /sign-in?returnTo=${encodeURIComponent("/acme.example.com/settings/appearance")}`,
    );
    expect(mocks.getDid).not.toHaveBeenCalled();
  });

  it("answers 404 for an address that is neither a DID nor a handle, without a lookup", async () => {
    await expect(resolveGroupParam("not a handle")).rejects.toThrow("notFound");
    expect(mocks.getDid).not.toHaveBeenCalled();
  });

  it("returns a DID directly without performing a handle lookup", async () => {
    await expect(resolveGroupParam(encodeURIComponent(GROUP))).resolves.toBe(GROUP);
    expect(mocks.getDid).not.toHaveBeenCalled();
  });

  it("resolves a handle for a signed-in visitor and returns 404 when unresolved", async () => {
    await expect(resolveGroupParam("acme.example.com")).resolves.toBe(GROUP);
    expect(mocks.getDid).toHaveBeenCalledWith("acme.example.com");

    mocks.getDid.mockResolvedValueOnce(null);
    await expect(resolveGroupParam("missing.example.com")).rejects.toThrow("notFound");
  });
});

describe("personal settings access", () => {
  it("grants layout and page access to regular signed-in users without restoring OAuth", async () => {
    expect(await getPersonalSettingsLayoutAccess()).toEqual({ status: "ok", user: { did: USER } });
    expect(mocks.readOAuthSession).not.toHaveBeenCalled();

    const page = await requirePersonalPage("/settings/appearance");
    expect(page.user).toEqual({ did: USER });
    expect(mocks.readOAuthSession).not.toHaveBeenCalled();
  });

  it("redirects self-owned groups from personal settings to group settings", async () => {
    mocks.getMemberships.mockResolvedValue([{ groupDid: USER, role: "owner" }]);
    expect(await getPersonalSettingsLayoutAccess()).toEqual({ status: "self-group", did: USER });

    await expect(requirePersonalPage("/settings/appearance")).rejects.toThrow(
      `redirect /${USER}/settings/appearance`,
    );
    await expect(requirePersonalSettings("/settings/groups")).rejects.toThrow(
      `redirect /${USER}/settings`,
    );
  });

  it("redirects signed-out callers to sign in", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    await expect(requirePersonalSettings("/settings/account")).rejects.toThrow(
      `redirect /sign-in?returnTo=${encodeURIComponent("/settings/account")}`,
    );
  });

  it("returns an accessible expired-session fallback when OAuth session has expired", async () => {
    mocks.readOAuthSession.mockResolvedValueOnce("expired");
    const result = await requirePersonalSettings("/settings/account");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    renderWithQuery(result.fallback as React.ReactElement);
    expect(
      screen.getByText("Your sign-in has expired. Sign in again to open settings."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeInTheDocument();
  });

  it("returns an unavailable fallback when session restore fails", async () => {
    mocks.readOAuthSession.mockRejectedValueOnce(new MockSessionUnavailableError("valkey down"));
    const result = await requirePersonalSettings("/settings/account");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    renderWithQuery(result.fallback as React.ReactElement);
    expect(
      screen.getByText("Settings can't be loaded right now. Please try again shortly."),
    ).toBeInTheDocument();
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});

describe("group settings access", () => {
  it("checks membership and role flags for group layout and settings gates", async () => {
    const layout = await groupSettingsLayoutAccess(GROUP);
    expect(layout).toMatchObject({
      status: "ok",
      groupDid: GROUP,
      role: "owner",
      isOwner: true,
      isAdmin: true,
      isSelfOwned: false,
    });
    expect(mocks.readOAuthSession).not.toHaveBeenCalled();

    const full = await requireGroupSettings(Promise.resolve({ actor: GROUP }), "/profile");
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(full.isOwner).toBe(true);
    expect(full.session).toBe(FAKE_SESSION);
  });

  it("redirects a user's own non-group DID back to personal settings", async () => {
    await expect(requireGroupPage(Promise.resolve({ actor: USER }))).rejects.toThrow(
      "redirect /settings",
    );
  });

  it("returns an accessible non-member fallback when the viewer does not belong to the group", async () => {
    const result = await requireGroupSettings(Promise.resolve({ actor: OTHER_GROUP }));
    expect(result.ok).toBe(false);
    if (result.ok) return;

    renderWithQuery(result.fallback as React.ReactElement);
    expect(
      screen.getByText(
        "You don't belong to this organization, so you can't view or change its settings.",
      ),
    ).toBeInTheDocument();
  });
});

describe("SettingsAccessFallback", () => {
  it("renders page header, profile link, and explanation for non-members on organization settings", () => {
    renderWithQuery(
      <SettingsAccessFallback kind="not-member" path={`/${GROUP}/settings`} groupDid={GROUP} />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Organization settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Organization settings are open to this organization's members."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View profile" })).toHaveAttribute("href", `/${GROUP}`);
    expect(
      screen.getByText(
        "You don't belong to this organization, so you can't view or change its settings.",
      ),
    ).toBeInTheDocument();
  });

  it("renders personal settings header and sign-in-again prompt when expired", () => {
    renderWithQuery(<SettingsAccessFallback kind="expired" path="/settings/account" />);

    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(
      screen.getByText("Your sign-in has expired. Sign in again to open settings."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeInTheDocument();
  });

  it("omits the page header in inline mode", () => {
    renderWithQuery(
      <SettingsAccessFallback kind="unavailable" path="/settings" groupDid={GROUP} inline />,
    );

    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(
      screen.getByText("Settings can't be loaded right now. Please try again shortly."),
    ).toBeInTheDocument();
  });
});
