import { renderWithQuery } from "@test/render";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UnlockActionResult } from "@/actions/settings/types";
import { UnlockDialog, useUnlockSession } from "./unlock-session";

function UnlockHarness({
  unlockFn,
  onUnlocked = vi.fn(),
  onClose = vi.fn(),
}: {
  unlockFn: (input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>;
  onUnlocked?: () => void;
  onClose?: () => void;
}) {
  const state = useUnlockSession(unlockFn, onUnlocked);
  return (
    <UnlockDialog
      open
      onClose={onClose}
      state={state}
      title="Unlock account settings"
      description="Confirm your password."
    />
  );
}

describe("UnlockDialog & useUnlockSession", () => {
  it("blocks Enter-key form submit when 2FA code is required and empty or whitespace", async () => {
    const unlockFn = vi
      .fn<(input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>>()
      .mockResolvedValueOnce({ ok: true, status: "twoFactorRequired" })
      .mockResolvedValueOnce({ ok: true, status: "ok" });
    const onUnlocked = vi.fn();

    const { user } = renderWithQuery(<UnlockHarness unlockFn={unlockFn} onUnlocked={onUnlocked} />);

    const passwordInput = screen.getByLabelText("Account password");
    await user.type(passwordInput, "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    const codeInput = await screen.findByLabelText("Email code");
    expect(screen.getByRole("button", { name: "Confirm code" })).toBeDisabled();
    expect(unlockFn).toHaveBeenCalledTimes(1);

    // Pressing Enter with empty or whitespace code must NOT bypass canSubmit.
    await user.type(codeInput, "   ");
    await user.keyboard("{Enter}");
    fireEvent.submit(codeInput.closest("form") as HTMLFormElement);
    expect(unlockFn).toHaveBeenCalledTimes(1);

    // Entering a valid 2FA code enables submit and passes trimmed authFactorToken.
    await user.clear(codeInput);
    await user.type(codeInput, " 482910 ");
    expect(screen.getByRole("button", { name: "Confirm code" })).toBeEnabled();
    fireEvent.submit(codeInput.closest("form") as HTMLFormElement);

    expect(unlockFn).toHaveBeenCalledTimes(2);
    expect(unlockFn).toHaveBeenLastCalledWith({
      password: "correct-horse-battery",
      authFactorToken: "482910",
    });
    expect(await screen.findByLabelText("Account password")).toHaveValue("");
    expect(onUnlocked).toHaveBeenCalledTimes(1);
  });

  it("shows accessible error messages for invalid password and invalid 2FA code", async () => {
    const unlockFn = vi
      .fn<(input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>>()
      .mockResolvedValueOnce({ ok: true, status: "invalid" })
      .mockResolvedValueOnce({ ok: true, status: "invalidCode" });

    const { user } = renderWithQuery(<UnlockHarness unlockFn={unlockFn} />);
    await user.type(screen.getByLabelText("Account password"), "wrong-pw");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/password wasn't accepted/i);

    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(
      await screen.findByText("That code wasn't accepted. Check it and try again."),
    ).toBeInTheDocument();
  });
});
