import { renderWithQuery } from "@test/render";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadgeForm } from "./badge-form";

type CreateBadgeResult =
  | { ok: true; uri: string; indexed: boolean }
  | { ok: false; message: string; fields?: Record<string, string> };

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
  createBadge: vi.fn<(repo: string, data: FormData) => Promise<CreateBadgeResult>>(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/badge", () => ({
  createBadge: (repo: string, data: FormData) => mocks.createBadge(repo, data),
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
      aria-label={label ?? "Add allowed account"}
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
    indexed: true,
  });
});

describe("BadgeForm", () => {
  it("submits self, specific, and anyone issuer policies with expected FormData", async () => {
    // 1. Default policy: self
    const first = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await first.user.type(screen.getByLabelText("Title (required)"), "Verified Steward");
    await first.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(1);
    const [selfRepo, selfData] = mocks.createBadge.mock.calls[0] as [string, FormData];
    expect(selfRepo).toBe(REPO);
    expect(selfData.get("title")).toBe("Verified Steward");
    expect(selfData.get("issuerPolicy")).toBe("self");
    expect(selfData.get("allowedIssuers")).toBeNull();
    first.unmount();

    // 2. Specific policy with self + added issuer
    const second = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await second.user.type(screen.getByLabelText("Title (required)"), "Peer Reviewer");
    await second.user.click(screen.getByRole("radio", { name: "Specific accounts" }));
    await second.user.type(screen.getByLabelText("Add allowed account"), "alice.bsky.social");
    await second.user.click(screen.getByRole("button", { name: "Add" }));
    await second.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(2);
    const [, specificData] = mocks.createBadge.mock.calls[1] as [string, FormData];
    expect(specificData.get("issuerPolicy")).toBe("specific");
    expect(JSON.parse(specificData.get("allowedIssuers") as string)).toEqual([
      REPO,
      "alice.bsky.social",
    ]);
    second.unmount();

    // 3. Anyone policy
    const third = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await third.user.type(screen.getByLabelText("Title (required)"), "Open Supporter");
    await third.user.click(screen.getByRole("radio", { name: "Anyone" }));
    await third.user.click(screen.getByRole("button", { name: "Create badge" }));

    expect(mocks.createBadge).toHaveBeenCalledTimes(3);
    const [, anyoneData] = mocks.createBadge.mock.calls[2] as [string, FormData];
    expect(anyoneData.get("issuerPolicy")).toBe("anyone");
    expect(anyoneData.get("allowedIssuers")).toBeNull();
  });

  it("clears the empty-issuers error immediately when typing into the issuer input", async () => {
    const { user } = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await user.type(screen.getByLabelText("Title (required)"), "Community Auditor");
    await user.click(screen.getByRole("radio", { name: "Specific accounts" }));
    await user.click(screen.getByRole("checkbox", { name: "Include this account" }));

    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(
      await screen.findByText("Add at least one account allowed to award this badge."),
    ).toBeInTheDocument();
    expect(mocks.createBadge).not.toHaveBeenCalled();

    const picker = screen.getByLabelText("Add allowed account");
    await user.type(picker, "bob.bsky.social");
    expect(
      screen.queryByText("Add at least one account allowed to award this badge."),
    ).not.toBeInTheDocument();

    // Clearing the input re-shows the error until an issuer is provided.
    await user.clear(picker);
    expect(
      await screen.findByText("Add at least one account allowed to award this badge."),
    ).toBeInTheDocument();
  });

  it("never exceeds 100 issuers or traps typed text when toggling includeSelf at capacity", async () => {
    const { user } = renderWithQuery(<BadgeForm repo={REPO} cancelHref="/work/badges" />);
    await user.type(screen.getByLabelText("Title (required)"), "Large Committee");
    await user.click(screen.getByRole("radio", { name: "Specific accounts" }));

    const includeSelfCheckbox = screen.getByRole("checkbox", { name: "Include this account" });
    await user.click(includeSelfCheckbox);
    expect(includeSelfCheckbox).not.toBeChecked();

    const picker = screen.getByLabelText("Add allowed account");
    const addButton = screen.getByRole("button", { name: "Add" });

    // Add 99 distinct issuers (still 1 slot left when includeSelf is false).
    for (let i = 1; i <= 99; i += 1) {
      fireEvent.change(picker, { target: { value: `member${i}.example.org` } });
      fireEvent.click(addButton);
    }

    // Type a 100th candidate without clicking Add, then toggle includeSelf ON (fills capacity to 100).
    fireEvent.change(picker, { target: { value: "overflow101.example.org" } });
    await user.click(includeSelfCheckbox);

    // Input is cleared (no trapped non-empty disabled text) and disabled at capacity.
    expect(picker).toHaveValue("");
    expect(picker).toBeDisabled();

    // Unchecking includeSelf frees one slot; adding a 100th external issuer disables includeSelf.
    await user.click(includeSelfCheckbox);
    expect(picker).toBeEnabled();
    fireEvent.change(picker, { target: { value: "member100.example.org" } });
    fireEvent.click(addButton);
    expect(picker).toBeDisabled();
    expect(includeSelfCheckbox).toBeDisabled();

    // Submitting sends exactly 100 issuers, never 101.
    await user.click(screen.getByRole("button", { name: "Create badge" }));
    expect(mocks.createBadge).toHaveBeenCalledTimes(1);
    const [, data] = mocks.createBadge.mock.calls[0] as [string, FormData];
    const allowed = JSON.parse(data.get("allowedIssuers") as string) as string[];
    expect(allowed).toHaveLength(100);
    expect(allowed).not.toContain("overflow101.example.org");
  });
});
