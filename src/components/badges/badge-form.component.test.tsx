import { renderWithQuery } from "@test/render";
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateBadgeResult, NewBadge } from "@/actions/badge";
import { BadgeForm } from "./badge-form";

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  createBadge: vi.fn<(repo: string, badge: NewBadge) => Promise<CreateBadgeResult>>(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/badge", () => ({
  createBadge: (repo: string, badge: NewBadge) => mocks.createBadge(repo, badge),
}));

vi.mock("@/components/accounts/actor-picker", () => ({
  ActorPicker: ({
    id,
    label,
    value,
    onChange,
    disabled,
    placeholder,
  }: {
    id?: string;
    label?: string;
    value: string;
    onChange: (next: string) => void;
    disabled?: boolean;
    placeholder?: string;
  }) => (
    <input
      id={id}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  ),
}));

const REPO = "did:plc:badgeowner11111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createBadge.mockResolvedValue({
    ok: true,
    uri: `at://${REPO}/app.certified.badge.definition/3lbadge1`,
    href: `/${REPO}/badge/3lbadge1`,
    indexed: true,
  });
});

describe("BadgeForm", () => {
  it("sends who may award the badge: this account, the accounts listed, or anyone", async () => {
    // 1. Default: only this account.
    const first = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await first.user.type(screen.getByLabelText("Title (required)"), "Verified Steward");
    await first.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(1);
    expect(mocks.createBadge).toHaveBeenLastCalledWith(REPO, {
      title: "Verified Steward",
      badgeType: "certification",
      description: "",
      icon: null,
      allowedIssuers: [REPO],
    });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    first.unmount();

    // 2. This account, one added, and one still in the input when Create is pressed.
    const second = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await second.user.type(screen.getByLabelText("Title (required)"), "Peer Reviewer");
    await second.user.click(screen.getByRole("radio", { name: "Specific accounts" }));
    const picker = screen.getByRole("textbox", { name: "Add allowed accounts" });
    await second.user.type(picker, "alice.bsky.social");
    await second.user.click(screen.getByRole("button", { name: "Add" }));
    expect(
      within(screen.getByRole("list", { name: "Allowed accounts" })).getByText("alice.bsky.social"),
    ).toBeInTheDocument();
    await second.user.type(picker, "carol.bsky.social");
    await second.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(2);
    expect(mocks.createBadge).toHaveBeenLastCalledWith(
      REPO,
      expect.objectContaining({
        allowedIssuers: [REPO, "alice.bsky.social", "carol.bsky.social"],
      }),
    );
    second.unmount();

    // 3. Anyone: no list at all, as an empty one would allow nobody.
    const third = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await third.user.type(screen.getByLabelText("Title (required)"), "Open Supporter");
    await third.user.click(screen.getByRole("radio", { name: "Anyone" }));
    await third.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(3);
    expect(mocks.createBadge).toHaveBeenLastCalledWith(
      REPO,
      expect.objectContaining({ allowedIssuers: null }),
    );
  });

  it("refuses a badge nobody could award, then takes an account that is typed but not added", async () => {
    const { user } = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await user.type(screen.getByLabelText("Title (required)"), "Community Auditor");
    await user.click(screen.getByRole("radio", { name: "Specific accounts" }));
    await user.click(screen.getByRole("checkbox", { name: "Include this account" }));

    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(
      await screen.findByText("Add at least one account allowed to award this badge."),
    ).toBeInTheDocument();
    expect(mocks.createBadge).not.toHaveBeenCalled();

    await user.type(
      screen.getByRole("textbox", { name: "Add allowed accounts" }),
      "bob.bsky.social",
    );
    expect(
      screen.queryByText("Add at least one account allowed to award this badge."),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(mocks.createBadge).toHaveBeenCalledTimes(1);
    expect(mocks.createBadge).toHaveBeenCalledWith(
      REPO,
      expect.objectContaining({ allowedIssuers: ["bob.bsky.social"] }),
    );
  });

  it("stops at 100 allowed accounts, this one included, however many are pasted", async () => {
    const { user } = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await user.type(screen.getByLabelText("Title (required)"), "Large Committee");
    await user.click(screen.getByRole("radio", { name: "Specific accounts" }));

    const picker = screen.getByRole("textbox", { name: "Add allowed accounts" });
    const pasted = Array.from({ length: 105 }, (_, index) => `member${index + 1}.example.org`);
    fireEvent.change(picker, { target: { value: pasted.join(", ") } });
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(picker).toHaveValue("");
    expect(picker).toBeDisabled();

    // Room for another once one is removed.
    await user.click(screen.getByRole("button", { name: "Remove member1.example.org" }));
    expect(picker).toBeEnabled();
    await user.type(picker, "late.example.org");
    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(mocks.createBadge).toHaveBeenCalledTimes(1);
    expect(mocks.createBadge.mock.calls[0][1].allowedIssuers).toEqual([
      REPO,
      ...pasted.slice(1, 99),
      "late.example.org",
    ]);
  });

  it("says so instead of sending one account too many when this one is included last", async () => {
    const { user } = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await user.type(screen.getByLabelText("Title (required)"), "Full Committee");
    await user.click(screen.getByRole("radio", { name: "Specific accounts" }));
    const self = screen.getByRole("checkbox", { name: "Include this account" });
    await user.click(self);
    const members = Array.from({ length: 100 }, (_, index) => `member${index + 1}.example.org`);
    fireEvent.change(screen.getByRole("textbox", { name: "Add allowed accounts" }), {
      target: { value: members.join(", ") },
    });
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(self);

    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(await screen.findByText("Choose at most 100 accounts.")).toBeInTheDocument();
    expect(mocks.createBadge).not.toHaveBeenCalled();

    await user.click(self);
    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(mocks.createBadge.mock.calls[0][1].allowedIssuers).toEqual(members);
  });
});
