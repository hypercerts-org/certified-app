import { renderWithQuery } from "@test/render";
import { act, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddListItemsResult, CreateListResult } from "@/actions/list";
import { AddItemsDialog, NewListDialog } from "./list-dialogs";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockCreateList =
  vi.fn<
    (
      repo: string,
      input: { kind: string; title: string; description: string },
    ) => Promise<CreateListResult>
  >();
const mockAddListItems =
  vi.fn<(repo: string, rkey: string, lines: string[]) => Promise<AddListItemsResult>>();
const mockToast = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock("@/actions/list", () => ({
  createList: (repo: string, input: { kind: string; title: string; description: string }) =>
    mockCreateList(repo, input),
  addListItems: (repo: string, rkey: string, lines: string[]) =>
    mockAddListItems(repo, rkey, lines),
}));

vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => mockToast(...args), {
    error: vi.fn(),
  }),
}));

const REPO = "did:plc:workspace11111111111111";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockPush.mockReset();
  mockRefresh.mockReset();
  mockCreateList.mockReset();
  mockAddListItems.mockReset();
  mockToast.mockReset();
});

describe("NewListDialog", () => {
  it("navigates to the new list page when createList returns indexed: true", async () => {
    mockCreateList.mockResolvedValue({
      ok: true,
      href: `/${REPO}/workspace/lists/list001`,
      indexed: true,
    });

    const { user } = renderWithQuery(<NewListDialog repo={REPO} />);
    await user.click(screen.getByRole("button", { name: "New list" }));

    const dialog = await screen.findByRole("dialog", { name: "New list" });
    await user.type(within(dialog).getByLabelText("Name"), "Watershed Stewards");
    await user.click(within(dialog).getByRole("button", { name: "Create list" }));

    expect(mockCreateList).toHaveBeenCalledWith(REPO, {
      kind: "Projects",
      title: "Watershed Stewards",
      description: "",
    });
    expect(mockPush).toHaveBeenCalledWith(`/${REPO}/workspace/lists/list001`);
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith("List created");
    expect(screen.queryByRole("dialog", { name: "New list" })).not.toBeInTheDocument();
  });

  it("refreshes in place without navigating into a 404 when createList returns indexed: false", async () => {
    mockCreateList.mockResolvedValue({
      ok: true,
      href: `/${REPO}/workspace/lists/list002`,
      indexed: false,
    });

    const { user } = renderWithQuery(<NewListDialog repo={REPO} />);
    await user.click(screen.getByRole("button", { name: "New list" }));

    const dialog = await screen.findByRole("dialog", { name: "New list" });
    await user.type(within(dialog).getByLabelText("Name"), "Pending List");
    await user.click(within(dialog).getByRole("button", { name: "Create list" }));

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith("List created", {
      description: "It may take a moment to appear.",
    });
    expect(screen.queryByRole("dialog", { name: "New list" })).not.toBeInTheDocument();
  });

  it("locks dismissal while createList is in flight and validates required name", async () => {
    const pending = deferred<CreateListResult>();
    mockCreateList.mockReturnValue(pending.promise);

    const { user } = renderWithQuery(<NewListDialog repo={REPO} />);
    await user.click(screen.getByRole("button", { name: "New list" }));
    const dialog = await screen.findByRole("dialog", { name: "New list" });

    // Empty name is rejected client-side.
    await user.click(within(dialog).getByRole("button", { name: "Create list" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Add a name for the list.");
    expect(mockCreateList).not.toHaveBeenCalled();

    // While submitting, Cancel is disabled and Escape does not close the dialog.
    await user.type(within(dialog).getByLabelText("Name"), "Busy List");
    await user.click(within(dialog).getByRole("button", { name: "Create list" }));

    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: "New list" })).toBeInTheDocument();

    await act(async () => {
      pending.resolve({
        ok: true,
        href: `/${REPO}/workspace/lists/list003`,
        indexed: true,
      });
    });
    expect(screen.queryByRole("dialog", { name: "New list" })).not.toBeInTheDocument();
  });
});

describe("AddItemsDialog", () => {
  it("keeps unresolved and wrong-kind lines in the textarea on partial failure while reporting added items", async () => {
    mockAddListItems.mockResolvedValue({
      ok: true,
      added: 1,
      skipped: 1,
      unresolved: ["@ghost.example"],
      wrongKind: ["at://did:plc:other/org.hypercerts.claim.activity/act1"],
      indexed: false,
    });

    const { user } = renderWithQuery(<AddItemsDialog repo={REPO} rkey="list001" noun="account" />);
    await user.click(screen.getByRole("button", { name: "Add items" }));
    const dialog = await screen.findByRole("dialog", { name: "Add items" });

    const textarea = within(dialog).getByLabelText("Items");
    await user.click(textarea);
    await user.paste(
      "@alice.example\n@already.example\n@ghost.example\nat://did:plc:other/org.hypercerts.claim.activity/act1",
    );
    await user.click(within(dialog).getByRole("button", { name: "Add 4 items" }));

    // Dialog stays open with only the failed lines retained for editing.
    expect(screen.getByRole("dialog", { name: "Add items" })).toBeInTheDocument();
    expect(textarea).toHaveValue(
      "@ghost.example\nat://did:plc:other/org.hypercerts.claim.activity/act1",
    );
    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent(/couldn't be found/);
    expect(alert).toHaveTextContent(/This list holds only accounts/);
    expect(mockToast).toHaveBeenCalledWith(
      "Added 1 item · 1 already in list · 1 not found · 1 not an account",
      { description: "Syncing with the index in the background." },
    );
  });
});
