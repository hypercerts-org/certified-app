import { renderWithQuery } from "@test/render";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { UnlockActionResult } from "@/actions/settings/types";
import { UnlockDialog } from "./unlock-session";

type Unlock = (input: {
  password: string;
  authFactorToken?: string;
}) => Promise<UnlockActionResult>;

function renderDialog(unlock: Unlock, onUnlocked = vi.fn()) {
  return renderWithQuery(
    <UnlockDialog
      open
      onClose={vi.fn()}
      unlock={unlock}
      onUnlocked={onUnlocked}
      title="Unlock account settings"
      description="Confirm your password."
    />,
  );
}

describe("UnlockDialog", () => {
  it("doesn't send without a password, or without the emailed code once one is asked for", async () => {
    const unlock = vi
      .fn<Unlock>()
      .mockResolvedValueOnce({ ok: true, status: "twoFactorRequired" })
      .mockResolvedValueOnce({ ok: true, status: "ok" });
    const onUnlocked = vi.fn();
    const { user } = renderDialog(unlock, onUnlocked);

    await user.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("Enter the password.")).toBeInTheDocument();
    expect(unlock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Account password"), "correct-horse-battery");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    const codeInput = await screen.findByLabelText("Email code");
    expect(unlock).toHaveBeenCalledTimes(1);

    // Each empty try would use up one of the few attempts the server allows.
    await user.type(codeInput, "   {Enter}");
    fireEvent.submit(codeInput.closest("form") as HTMLFormElement);
    await act(async () => {});
    expect(screen.getByText("Enter the code from your email.")).toBeInTheDocument();
    expect(unlock).toHaveBeenCalledTimes(1);

    await user.clear(codeInput);
    await user.type(codeInput, " 482910 ");
    await user.click(screen.getByRole("button", { name: "Confirm code" }));

    expect(unlock).toHaveBeenCalledTimes(2);
    expect(unlock).toHaveBeenLastCalledWith({
      password: "correct-horse-battery",
      authFactorToken: "482910",
    });
    expect(onUnlocked).toHaveBeenCalledTimes(1);
    // The password doesn't stay behind.
    expect(screen.getByLabelText("Account password")).toHaveValue("");
  });

  it("says when the password or the code wasn't accepted, and lets either be tried again", async () => {
    const unlock = vi
      .fn<Unlock>()
      .mockResolvedValueOnce({ ok: true, status: "invalid" })
      .mockResolvedValueOnce({ ok: true, status: "twoFactorRequired" })
      .mockResolvedValueOnce({ ok: true, status: "invalidCode" })
      .mockResolvedValueOnce({ ok: true, status: "ok" });
    const onUnlocked = vi.fn();
    const { user } = renderDialog(unlock, onUnlocked);
    await user.type(screen.getByLabelText("Account password"), "wrong-pw");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/password wasn't accepted/i);

    await user.click(screen.getByRole("button", { name: "Unlock" }));
    const codeInput = await screen.findByLabelText("Email code");
    expect(screen.queryByText(/password wasn't accepted/i)).not.toBeInTheDocument();
    await user.type(codeInput, "111111");
    await user.click(screen.getByRole("button", { name: "Confirm code" }));
    expect(
      await screen.findByText("That code wasn't accepted. Check it and try again."),
    ).toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, "482910");
    await user.click(screen.getByRole("button", { name: "Confirm code" }));
    expect(onUnlocked).toHaveBeenCalledTimes(1);
  });
});
