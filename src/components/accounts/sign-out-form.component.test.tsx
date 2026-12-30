import { createTestQueryClient, renderWithQuery } from "@test/render";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOutMock = vi.fn<(form?: FormData) => Promise<void>>();

vi.mock("@/actions/auth", () => ({
  signOut: (form?: FormData) => signOutMock(form),
}));

vi.resetModules();
const { SignInAgain, SignOutForm } = await import("./sign-out-form");

beforeEach(() => {
  vi.resetAllMocks();
  signOutMock.mockResolvedValue(undefined);
});

describe("SignOutForm", () => {
  it("clears cached queries from QueryClient and invokes signOut on submit", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(["viewer", "profile"], { did: "did:plc:alice" });
    queryClient.setQueryData(["reactions", "at://did:plc:alice/post/1"], { count: 3 });

    const { user } = renderWithQuery(
      <SignOutForm>
        <button type="submit">Sign out</button>
      </SignOutForm>,
      { queryClient },
    );

    expect(queryClient.getQueryCache().getAll()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(queryClient.getQueryData(["viewer", "profile"])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    const submitted = signOutMock.mock.calls[0]?.[0];
    expect(submitted).toBeInstanceOf(FormData);
    expect(submitted?.get("next")).toBeNull();
  });

  it("submits the optional next destination", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(["viewer", "orgs"], ["org-1"]);

    const { user } = renderWithQuery(
      <SignOutForm next="/explore">
        <button type="submit">Log out</button>
      </SignOutForm>,
      { queryClient },
    );

    const button = screen.getByRole("button", { name: "Log out" });
    await user.click(button);

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    const submitted = signOutMock.mock.calls[0]?.[0];
    expect(submitted).toBeInstanceOf(FormData);
    expect(submitted?.get("next")).toBe("/explore");
  });
});

describe("SignInAgain", () => {
  it("renders the expired-session explanation and submits sign-out returning to sign-in", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(["settings", "account"], { email: "alice@example.com" });

    const { user } = renderWithQuery(
      <SignInAgain path="/settings/account">
        Your sign-in has expired. Sign in again to open settings.
      </SignInAgain>,
      { queryClient },
    );

    expect(
      screen.getByText("Your sign-in has expired. Sign in again to open settings."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign in again" }));

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(signOutMock).toHaveBeenCalledTimes(1);
    const submitted = signOutMock.mock.calls[0]?.[0];
    expect(submitted?.get("next")).toBe(
      `/sign-in?returnTo=${encodeURIComponent("/settings/account")}`,
    );
  });
});
