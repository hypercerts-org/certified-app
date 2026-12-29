import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PromoteToGroupResult } from "@/actions/settings/types";
import { getGroupSettingsHref } from "@/lib/navigation/routes";
import { TurnAccountIntoGroupRow } from "./import-as-group-section";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  promotePersonalAccountToGroup:
    vi.fn<
      (input: { password: string; authFactorToken?: string }) => Promise<PromoteToGroupResult>
    >(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/settings/group-import", () => ({
  promotePersonalAccountToGroup: (input: { password: string; authFactorToken?: string }) =>
    mocks.promotePersonalAccountToGroup(input),
}));

const DID = "did:plc:personalaccount111111111";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("TurnAccountIntoGroupRow", () => {
  it("reports an unknown-outcome reload message when promotePersonalAccountToGroup rejects", async () => {
    mocks.promotePersonalAccountToGroup.mockRejectedValueOnce(new Error("gateway timeout"));

    const { user } = renderWithQuery(
      <TurnAccountIntoGroupRow did={DID} handle="alice.bsky.social" />,
    );

    await user.click(screen.getByRole("button", { name: "Convert" }));
    await user.type(screen.getByLabelText("Account password"), "my-secret-pw");
    await user.click(screen.getByRole("button", { name: "Turn into an organization account" }));

    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Turn into an organization account" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't confirm/i);
    expect(alert).toHaveTextContent(/reload to check/i);
    expect(alert).not.toHaveTextContent(/couldn't reach the server/i);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("renders a single server refusal alert without duplicate error banners", async () => {
    mocks.promotePersonalAccountToGroup.mockResolvedValueOnce({
      ok: false,
      message: "This account is already registered as an organization.",
    });

    const { user } = renderWithQuery(
      <TurnAccountIntoGroupRow did={DID} handle="alice.bsky.social" />,
    );

    await user.click(screen.getByRole("button", { name: "Convert" }));
    await user.type(screen.getByLabelText("Account password"), "my-secret-pw");
    await user.click(screen.getByRole("button", { name: "Turn into an organization account" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Turn into an organization account" }),
    );

    const alerts = await screen.findAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent("This account is already registered as an organization.");
  });

  it("redirects to group settings and toasts on successful conversion", async () => {
    mocks.promotePersonalAccountToGroup.mockResolvedValueOnce({
      ok: true,
      status: "ok",
      groupDid: DID,
      handle: "alice.bsky.social",
    });

    const { user } = renderWithQuery(
      <TurnAccountIntoGroupRow did={DID} handle="alice.bsky.social" />,
    );

    await user.click(screen.getByRole("button", { name: "Convert" }));
    await user.type(screen.getByLabelText("Account password"), "my-secret-pw");
    await user.click(screen.getByRole("button", { name: "Turn into an organization account" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Turn into an organization account" }),
    );

    expect(mocks.toast).toHaveBeenCalledWith("@alice.bsky.social is now an organization account");
    expect(mocks.push).toHaveBeenCalledWith(getGroupSettingsHref(DID));
  });
});
