import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SimpleResult, UnlockActionResult } from "@/actions/settings/types";
import { EmailRow } from "./email-row";

const mocks = {
  toast: vi.fn<(message: string) => void>(),
  requestEmailUpdate:
    vi.fn<
      (
        groupDid?: string,
      ) => Promise<
        { ok: true; tokenRequired: boolean } | { ok: false; message: string; locked?: boolean }
      >
    >(),
  requestEmailConfirmation: vi.fn<(groupDid?: string) => Promise<SimpleResult>>(),
  updateAccountEmail:
    vi.fn<(input: { email: string; token?: string }, groupDid?: string) => Promise<SimpleResult>>(),
  confirmAccountEmail:
    vi.fn<(input: { email: string; token: string }, groupDid?: string) => Promise<SimpleResult>>(),
  unlockAccountSession:
    vi.fn<(input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>>(),
};

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

vi.mock("@/actions/settings/account", () => ({
  requestEmailUpdate: (groupDid?: string) => mocks.requestEmailUpdate(groupDid),
  requestEmailConfirmation: (groupDid?: string) => mocks.requestEmailConfirmation(groupDid),
  updateAccountEmail: (input: { email: string; token?: string }, groupDid?: string) =>
    mocks.updateAccountEmail(input, groupDid),
  confirmAccountEmail: (input: { email: string; token: string }, groupDid?: string) =>
    mocks.confirmAccountEmail(input, groupDid),
  unlockAccountSession: (input: { password: string; authFactorToken?: string }) =>
    mocks.unlockAccountSession(input),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("EmailRow", () => {
  it("preserves user input and retries updateAccountEmail without re-sending a code when session expires mid-submit", async () => {
    mocks.requestEmailUpdate.mockResolvedValueOnce({ ok: true, tokenRequired: true });
    mocks.updateAccountEmail
      .mockResolvedValueOnce({ ok: false, locked: true, message: "Session expired." })
      .mockResolvedValueOnce({ ok: true });
    mocks.unlockAccountSession.mockResolvedValueOnce({ ok: true, status: "ok" });

    const { user } = renderWithQuery(<EmailRow initialEmail="old@example.org" initialConfirmed />);

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    const codeInput = await screen.findByLabelText("Verification code");
    const newEmailInput = screen.getByLabelText("New email");
    const confirmInput = screen.getByLabelText("Confirm new email");

    await user.type(codeInput, "TOKEN-9911");
    await user.type(newEmailInput, "new@example.org");
    await user.type(confirmInput, "new@example.org");

    await user.click(screen.getByRole("button", { name: "Save" }));

    // Session expired during updateAccountEmail: UnlockDialog opens while form inputs remain intact.
    const dialog = await screen.findByRole("dialog");
    expect(codeInput).toHaveValue("TOKEN-9911");
    expect(newEmailInput).toHaveValue("new@example.org");
    expect(confirmInput).toHaveValue("new@example.org");

    await user.type(within(dialog).getByLabelText("Account password"), "secret-pw");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));

    // Unlocking resumes updateAccountEmail directly — NEVER re-calling requestEmailUpdate!
    expect(await screen.findByText(/Email updated to/i)).toBeInTheDocument();
    expect(mocks.requestEmailUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.updateAccountEmail).toHaveBeenCalledTimes(2);
    expect(mocks.updateAccountEmail).toHaveBeenLastCalledWith(
      { email: "new@example.org", token: "TOKEN-9911" },
      undefined,
    );
    expect(mocks.toast).toHaveBeenCalledWith("Email updated");
  });

  it("preserves confirmCode and retries confirmAccountEmail without re-sending confirmation email on mid-submit lock", async () => {
    mocks.requestEmailConfirmation.mockResolvedValueOnce({ ok: true });
    mocks.confirmAccountEmail
      .mockResolvedValueOnce({ ok: false, locked: true, message: "Session expired." })
      .mockResolvedValueOnce({ ok: true });
    mocks.unlockAccountSession.mockResolvedValueOnce({ ok: true, status: "ok" });

    const { user } = renderWithQuery(
      <EmailRow initialEmail="unverified@example.org" initialConfirmed={false} />,
    );

    await user.click(screen.getByRole("button", { name: "Verify" }));
    const codeInput = await screen.findByLabelText("Confirmation code");
    await user.type(codeInput, "CONF-4455");
    await user.click(screen.getByRole("button", { name: "Verify email" }));

    const dialog = await screen.findByRole("dialog");
    expect(codeInput).toHaveValue("CONF-4455");

    await user.type(within(dialog).getByLabelText("Account password"), "secret-pw");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));

    expect(await screen.findByText("unverified@example.org")).toBeInTheDocument();
    expect(mocks.requestEmailConfirmation).toHaveBeenCalledTimes(1);
    expect(mocks.confirmAccountEmail).toHaveBeenCalledTimes(2);
    expect(mocks.confirmAccountEmail).toHaveBeenLastCalledWith(
      { email: "unverified@example.org", token: "CONF-4455" },
      undefined,
    );
    expect(mocks.toast).toHaveBeenCalledWith("Email confirmed");
  });

  it("keeps typed values intact when canceling UnlockDialog after mid-submit lock", async () => {
    mocks.requestEmailUpdate.mockResolvedValueOnce({ ok: true, tokenRequired: true });
    mocks.updateAccountEmail.mockResolvedValueOnce({
      ok: false,
      locked: true,
      message: "Session expired.",
    });

    const { user } = renderWithQuery(<EmailRow initialEmail="old@example.org" initialConfirmed />);

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Continue" }));

    await user.type(await screen.findByLabelText("Verification code"), "KEEP-ME");
    await user.type(screen.getByLabelText("New email"), "next@example.org");
    await user.type(screen.getByLabelText("Confirm new email"), "next@example.org");
    await user.click(screen.getByRole("button", { name: "Save" }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.getByLabelText("Verification code")).toHaveValue("KEEP-ME");
    expect(screen.getByLabelText("New email")).toHaveValue("next@example.org");
    expect(screen.getByLabelText("Confirm new email")).toHaveValue("next@example.org");
  });
});
