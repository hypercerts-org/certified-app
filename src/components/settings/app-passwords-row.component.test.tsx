import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppPasswordInfo,
  CreatedAppPassword,
  SimpleResult,
  UnlockActionResult,
} from "@/actions/settings/types";
import { AppPasswordsRow } from "./app-passwords-row";

const mocks = {
  toast: vi.fn<(message: string) => void>(),
  toastError: vi.fn<(message: string) => void>(),
  lockAccountSession: vi.fn<() => Promise<SimpleResult>>(),
  unlockAccountSession:
    vi.fn<(input: { password: string; authFactorToken?: string }) => Promise<UnlockActionResult>>(),
  getPersonalAppPasswords:
    vi.fn<
      () => Promise<
        | { ok: true; passwords: AppPasswordInfo[] }
        | { ok: false; message: string; locked?: boolean }
      >
    >(),
  createPersonalAppPassword:
    vi.fn<
      (
        name: string,
      ) => Promise<
        { ok: true; created: CreatedAppPassword } | { ok: false; message: string; locked?: boolean }
      >
    >(),
  revokePersonalAppPassword: vi.fn<(name: string) => Promise<SimpleResult>>(),
};

vi.mock("sonner", () => ({
  toast: Object.assign((message: string) => mocks.toast(message), {
    error: (message: string) => mocks.toastError(message),
  }),
}));

vi.mock("@/actions/settings/account", () => ({
  lockAccountSession: () => mocks.lockAccountSession(),
  unlockAccountSession: (input: { password: string; authFactorToken?: string }) =>
    mocks.unlockAccountSession(input),
}));

vi.mock("@/actions/settings/app-password", () => ({
  getPersonalAppPasswords: () => mocks.getPersonalAppPasswords(),
  createPersonalAppPassword: (name: string) => mocks.createPersonalAppPassword(name),
  revokePersonalAppPassword: (name: string) => mocks.revokePersonalAppPassword(name),
}));

const EXISTING_PASSWORDS: AppPasswordInfo[] = [
  { name: "Bluesky phone", createdAt: "2026-05-01T12:00:00.000Z" },
  { name: "CLI script", createdAt: "2026-05-10T12:00:00.000Z" },
];

const CREATED: CreatedAppPassword = {
  name: "Backup laptop",
  password: "abcd-efgh-ijkl-mnop",
  createdAt: "2026-06-15T12:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("AppPasswordsRow", () => {
  it("stays open and toasts error when lockAccountSession returns ok: false, then clears items on successful lock", async () => {
    mocks.getPersonalAppPasswords.mockResolvedValue({ ok: true, passwords: EXISTING_PASSWORDS });
    mocks.lockAccountSession
      .mockResolvedValueOnce({ ok: false, message: "Couldn't lock the session right now." })
      .mockResolvedValueOnce({ ok: true });

    const { user } = renderWithQuery(<AppPasswordsRow />);

    // Initially unlocked and showing password count.
    expect(await screen.findByText("2 app passwords")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Manage" }));
    expect(await screen.findByLabelText("New app password")).toBeInTheDocument();

    // First Done fails to lock: row must stay open and toast the server message.
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(mocks.toastError).toHaveBeenCalledWith("Couldn't lock the session right now.");
    expect(screen.getByLabelText("New app password")).toBeInTheDocument();

    // Second Done succeeds: closes panel, clears stale count, and shows locked prompt.
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText(/App passwords are protected/i)).toBeInTheDocument();
    expect(screen.queryByText("2 app passwords")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlock" })).toBeInTheDocument();
  });

  it("keeps a password just created in view through a locked session, a retry and a failed Done, until Done works", async () => {
    mocks.getPersonalAppPasswords
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      // The refresh after creating finds the session locked,
      .mockResolvedValueOnce({ ok: false, locked: true, message: "Your session has locked." })
      // the one after unlocking fails, and Try again works.
      .mockResolvedValueOnce({ ok: false, message: "Couldn't load app passwords." })
      .mockResolvedValueOnce({ ok: true, passwords: [...EXISTING_PASSWORDS, CREATED] });
    mocks.createPersonalAppPassword.mockResolvedValueOnce({ ok: true, created: CREATED });
    mocks.unlockAccountSession.mockResolvedValueOnce({ ok: true, status: "ok" });
    mocks.lockAccountSession
      .mockResolvedValueOnce({ ok: false, message: "Couldn't lock the session right now." })
      .mockResolvedValueOnce({ ok: true });

    const { user } = renderWithQuery(<AppPasswordsRow />);
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.type(await screen.findByLabelText("New app password"), "Backup laptop");
    await user.click(screen.getByRole("button", { name: "Create password" }));

    // It can't be shown again, so locking must not take it away before it is copied.
    expect(await screen.findByRole("button", { name: "Unlock" })).toBeInTheDocument();
    expect(screen.getByText(CREATED.password)).toBeInTheDocument();
    expect(screen.getByText(/won't be shown again/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unlock" }));
    const dialog = await screen.findByRole("dialog", { name: "Unlock app passwords" });
    await user.type(within(dialog).getByLabelText("Account password"), "secret-pw");
    await user.click(within(dialog).getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("Couldn't load app passwords.")).toBeInTheDocument();
    expect(screen.getByText(CREATED.password)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Revoke Backup laptop" })).toBeInTheDocument();
    expect(screen.getByText(CREATED.password)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(mocks.toastError).toHaveBeenCalledWith("Couldn't lock the session right now.");
    expect(screen.getByLabelText("New app password")).toBeInTheDocument();
    expect(screen.getByText(CREATED.password)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText(/App passwords are protected/i)).toBeInTheDocument();
    expect(screen.queryByText(CREATED.password)).not.toBeInTheDocument();
  });

  it("takes a new password off the screen once it is copied, also when the session has locked", async () => {
    mocks.getPersonalAppPasswords
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      .mockResolvedValueOnce({ ok: false, locked: true, message: "Your session has locked." });
    mocks.createPersonalAppPassword.mockResolvedValueOnce({ ok: true, created: CREATED });

    const { user } = renderWithQuery(<AppPasswordsRow />);
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.type(await screen.findByLabelText("New app password"), "Backup laptop");
    await user.click(screen.getByRole("button", { name: "Create password" }));
    expect(await screen.findByText(CREATED.password)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Unlock" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "I've copied it" }));
    expect(screen.queryByText(CREATED.password)).not.toBeInTheDocument();
  });

  it("takes a password just created out of view once it is revoked, but not when another is", async () => {
    mocks.getPersonalAppPasswords.mockResolvedValue({
      ok: true,
      passwords: [...EXISTING_PASSWORDS, CREATED],
    });
    mocks.createPersonalAppPassword.mockResolvedValueOnce({ ok: true, created: CREATED });
    mocks.revokePersonalAppPassword.mockResolvedValue({ ok: true });

    const { user } = renderWithQuery(<AppPasswordsRow />);
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.type(await screen.findByLabelText("New app password"), "Backup laptop");
    await user.click(screen.getByRole("button", { name: "Create password" }));
    expect(await screen.findByText(CREATED.password)).toBeInTheDocument();

    const revoke = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `Revoke ${name}` }));
      const dialog = await screen.findByRole("dialog", { name: `Revoke "${name}"?` });
      await user.click(within(dialog).getByRole("button", { name: "Revoke" }));
      expect(mocks.revokePersonalAppPassword).toHaveBeenLastCalledWith(name);
    };
    await revoke("CLI script");
    expect(screen.getByText(CREATED.password)).toBeInTheDocument();
    await revoke("Backup laptop");
    expect(screen.queryByText(CREATED.password)).not.toBeInTheDocument();
  });
});
