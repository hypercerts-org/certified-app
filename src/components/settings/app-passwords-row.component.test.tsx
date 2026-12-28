import { renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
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

  it("preserves the newly created one-time password even if the post-create refresh hits locked: true", async () => {
    mocks.getPersonalAppPasswords
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      .mockResolvedValueOnce({ ok: true, passwords: EXISTING_PASSWORDS })
      .mockResolvedValueOnce({ ok: false, locked: true, message: "Your session has locked." });
    mocks.createPersonalAppPassword.mockResolvedValueOnce({
      ok: true,
      created: {
        name: "Backup laptop",
        password: "abcd-efgh-ijkl-mnop",
        createdAt: "2026-06-15T12:00:00.000Z",
      },
    });

    const { user } = renderWithQuery(<AppPasswordsRow />);
    await user.click(await screen.findByRole("button", { name: "Manage" }));

    await user.type(await screen.findByLabelText("New app password"), "Backup laptop");
    await user.click(screen.getByRole("button", { name: "Create password" }));

    // Even though refresh() returned locked: true, the one-time password remains visible to copy.
    expect(await screen.findByText("abcd-efgh-ijkl-mnop")).toBeInTheDocument();
    expect(screen.getByText(/won't be shown again/i)).toBeInTheDocument();
    expect(screen.getByText("Your session has locked.")).toBeInTheDocument();
  });
});
