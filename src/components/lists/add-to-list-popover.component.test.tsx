import { renderWithQuery } from "@test/render";
import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CreateListWithItemResult,
  ListMembershipRow,
  ListsForItemResult,
  ToggleListItemResult,
} from "@/actions/list";
import { AddToListPopover } from "./add-to-list-popover";

const mockGetListsForItem =
  vi.fn<(repo: string, kind: string, target: string) => Promise<ListsForItemResult>>();
const mockSetListMembership =
  vi.fn<
    (
      repo: string,
      rkey: string,
      input: { kind: string; target: string; include: boolean },
    ) => Promise<ToggleListItemResult>
  >();
const mockCreateListWithItem =
  vi.fn<
    (
      repo: string,
      input: { kind: string; title: string; target: string },
    ) => Promise<CreateListWithItemResult>
  >();
const mockToast = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/actions/list", () => ({
  getListsForItem: (repo: string, kind: string, target: string) =>
    mockGetListsForItem(repo, kind, target),
  setListMembership: (
    repo: string,
    rkey: string,
    input: { kind: string; target: string; include: boolean },
  ) => mockSetListMembership(repo, rkey, input),
  createListWithItem: (repo: string, input: { kind: string; title: string; target: string }) =>
    mockCreateListWithItem(repo, input),
}));

vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => mockToast(...args), {
    error: (...args: unknown[]) => mockToastError(...args),
  }),
}));

const REPO = "did:plc:actor111111111111111111";
const TARGET = "did:plc:subject2222222222222222";

const EXISTING_LIST: ListMembershipRow = {
  uri: `at://${REPO}/org.hypercerts.collection/existing1`,
  rkey: "existing1",
  title: "Bioregion Allies",
  itemCount: 3,
  included: false,
};

const NEW_LIST: ListMembershipRow = {
  uri: `at://${REPO}/org.hypercerts.collection/fresh001`,
  rkey: "fresh001",
  title: "Watershed Cohort",
  itemCount: 1,
  included: true,
};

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
  mockGetListsForItem.mockReset();
  mockSetListMembership.mockReset();
  mockCreateListWithItem.mockReset();
  mockToast.mockReset();
  mockToastError.mockReset();
});

describe("AddToListPopover", () => {
  it("preserves a newly created list when an earlier getListsForItem response arrives late", async () => {
    const initialLoad = deferred<ListsForItemResult>();
    mockGetListsForItem.mockReturnValue(initialLoad.promise);
    mockCreateListWithItem.mockResolvedValue({ ok: true, list: NEW_LIST, indexed: true });

    const { user } = renderWithQuery(
      <AddToListPopover
        open
        onClose={vi.fn()}
        repo={REPO}
        kind="Accounts"
        target={TARGET}
        targetLabel="Alice"
      >
        <button type="button">Anchor</button>
      </AddToListPopover>,
    );

    // User creates a new list while getListsForItem is still in flight.
    await user.type(screen.getByLabelText("New account list"), "Watershed Cohort");
    await user.click(screen.getByRole("button", { name: "Create account list and add" }));

    expect(await screen.findByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();

    // Now the stale initial getListsForItem resolves without the newly created list.
    await act(async () => {
      initialLoad.resolve({ ok: true, lists: [EXISTING_LIST] });
    });

    // Both the newly created list AND the fetched list must be present.
    expect(screen.getByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Bioregion Allies/ })).not.toBeChecked();
  });

  it("clears loadError on creation success and supports retrying a failed initial load", async () => {
    mockGetListsForItem
      .mockResolvedValueOnce({
        ok: false,
        reason: "unavailable",
        message: "Couldn't load lists right now.",
      })
      .mockResolvedValueOnce({
        ok: true,
        lists: [EXISTING_LIST],
      });

    const { user } = renderWithQuery(
      <AddToListPopover
        open
        onClose={vi.fn()}
        repo={REPO}
        kind="Accounts"
        target={TARGET}
        targetLabel="Alice"
      >
        <button type="button">Anchor</button>
      </AddToListPopover>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load lists right now.");

    // Retry button loads the lists and clears the error banner.
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("checkbox", { name: /Bioregion Allies/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Verify creating a list also clears an active loadError banner.
    mockGetListsForItem.mockResolvedValueOnce({
      ok: false,
      reason: "unavailable",
      message: "Couldn't load lists right now.",
    });
    mockCreateListWithItem.mockResolvedValueOnce({ ok: true, list: NEW_LIST, indexed: true });

    const second = renderWithQuery(
      <AddToListPopover
        open
        onClose={vi.fn()}
        repo={REPO}
        kind="Accounts"
        target="did:plc:other333333333333333333"
        targetLabel="Bob"
      >
        <button type="button">Anchor 2</button>
      </AddToListPopover>,
    );
    expect(await second.findByRole("alert")).toHaveTextContent("Couldn't load lists right now.");

    await second.user.type(
      second.getAllByLabelText("New account list").at(-1) as HTMLElement,
      "Watershed Cohort",
    );
    await second.user.click(
      second.getAllByRole("button", { name: "Create account list and add" }).at(-1) as HTMLElement,
    );
    expect(await second.findByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();
    expect(second.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rolls back optimistic membership toggle on error and blocks dismissal while busy", async () => {
    const toggleDeferred = deferred<ToggleListItemResult>();
    const onClose = vi.fn();
    mockGetListsForItem.mockResolvedValue({ ok: true, lists: [EXISTING_LIST] });
    mockSetListMembership.mockReturnValue(toggleDeferred.promise);

    const { user } = renderWithQuery(
      <AddToListPopover
        open
        onClose={onClose}
        repo={REPO}
        kind="Accounts"
        target={TARGET}
        targetLabel="Alice"
      >
        <button type="button">Anchor</button>
      </AddToListPopover>,
    );

    const checkbox = await screen.findByRole("checkbox", { name: /Bioregion Allies/ });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText("3 items")).toBeInTheDocument();

    await user.click(checkbox);

    // Optimistically checked, count incremented, and Close button disabled while busy.
    expect(checkbox).toBeChecked();
    expect(screen.getByText("4 items")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close Add to list" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    // Failure rolls back checked state and count and reports error via toast.
    await act(async () => {
      toggleDeferred.resolve({
        ok: false,
        reason: "unavailable",
        message: "Couldn't update the list right now.",
      });
    });

    expect(checkbox).not.toBeChecked();
    expect(screen.getByText("3 items")).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith("Couldn't update the list right now.");
    expect(screen.getByRole("button", { name: "Close Add to list" })).toBeEnabled();
  });
});
