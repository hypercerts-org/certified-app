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

type ItemToList = { kind: string; target: string };

const mockGetListsForItem =
  vi.fn<(repo: string, item: ItemToList) => Promise<ListsForItemResult>>();
const mockSetListMembership =
  vi.fn<
    (
      repo: string,
      rkey: string,
      item: ItemToList,
      include: boolean,
    ) => Promise<ToggleListItemResult>
  >();
const mockCreateListWithItem =
  vi.fn<(repo: string, item: ItemToList, title: string) => Promise<CreateListWithItemResult>>();
const mockToast = vi.fn();
const mockToastError = vi.fn();

vi.mock("@/actions/list", () => ({
  getListsForItem: (repo: string, item: ItemToList) => mockGetListsForItem(repo, item),
  setListMembership: (repo: string, rkey: string, item: ItemToList, include: boolean) =>
    mockSetListMembership(repo, rkey, item, include),
  createListWithItem: (repo: string, item: ItemToList, title: string) =>
    mockCreateListWithItem(repo, item, title),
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

function renderPopover(onClose = vi.fn()) {
  return renderWithQuery(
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
}

beforeEach(() => {
  mockGetListsForItem.mockReset();
  mockSetListMembership.mockReset();
  mockCreateListWithItem.mockReset();
  mockToast.mockReset();
  mockToastError.mockReset();
});

describe("AddToListPopover", () => {
  it("keeps a list just created when the lists asked for before it arrive after it", async () => {
    const initialLoad = deferred<ListsForItemResult>();
    mockGetListsForItem.mockReturnValue(initialLoad.promise);
    mockCreateListWithItem.mockResolvedValue({ ok: true, list: NEW_LIST, indexed: true });

    const { user } = renderPopover();

    await user.type(await screen.findByLabelText("New account list"), "Watershed Cohort");
    await user.click(screen.getByRole("button", { name: "Create account list and add" }));
    expect(await screen.findByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();
    expect(mockCreateListWithItem).toHaveBeenCalledWith(
      REPO,
      { kind: "Accounts", target: TARGET },
      "Watershed Cohort",
    );

    // The answer was made before the list existed, so it doesn't name it.
    await act(async () => {
      initialLoad.resolve({ ok: true, lists: [EXISTING_LIST] });
    });

    expect(screen.getByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Bioregion Allies/ })).not.toBeChecked();
  });

  it("shows a new list once when the lists arrive with it before the create answers", async () => {
    const initialLoad = deferred<ListsForItemResult>();
    const created = deferred<CreateListWithItemResult>();
    mockGetListsForItem.mockReturnValue(initialLoad.promise);
    mockCreateListWithItem.mockReturnValue(created.promise);

    const { user } = renderPopover();
    await user.type(await screen.findByLabelText("New account list"), "Watershed Cohort");
    await user.click(screen.getByRole("button", { name: "Create account list and add" }));
    await act(async () => {
      initialLoad.resolve({ ok: true, lists: [NEW_LIST, EXISTING_LIST] });
    });
    await act(async () => {
      created.resolve({ ok: true, list: NEW_LIST, indexed: true });
    });

    expect(screen.getAllByRole("checkbox", { name: /Watershed Cohort/ })).toHaveLength(1);
  });

  it("keeps saying the lists didn't load after creating one, and loads the rest on Try again", async () => {
    mockGetListsForItem
      .mockResolvedValueOnce({
        ok: false,
        reason: "unavailable",
        message: "Couldn't load lists right now.",
      })
      // By now the index has the new list too: it must not show twice.
      .mockResolvedValueOnce({ ok: true, lists: [EXISTING_LIST, NEW_LIST] });
    mockCreateListWithItem.mockResolvedValue({ ok: true, list: NEW_LIST, indexed: true });

    const { user } = renderPopover();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load lists right now.");

    await user.type(screen.getByLabelText("New account list"), "Watershed Cohort");
    await user.click(screen.getByRole("button", { name: "Create account list and add" }));
    expect(await screen.findByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();

    // Without the error, the one new list would look like all there are.
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load lists right now.");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("checkbox", { name: /Bioregion Allies/ })).not.toBeChecked();
    expect(screen.getAllByRole("checkbox", { name: /Watershed Cohort/ })).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: /Watershed Cohort/ })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rolls back optimistic membership toggle on error and blocks dismissal while busy", async () => {
    const toggleDeferred = deferred<ToggleListItemResult>();
    const onClose = vi.fn();
    mockGetListsForItem.mockResolvedValue({ ok: true, lists: [EXISTING_LIST] });
    mockSetListMembership.mockReturnValue(toggleDeferred.promise);

    const { user } = renderPopover(onClose);

    const checkbox = await screen.findByRole("checkbox", { name: /Bioregion Allies/ });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText("3 items")).toBeInTheDocument();

    await user.click(checkbox);

    expect(mockSetListMembership).toHaveBeenCalledWith(
      REPO,
      "existing1",
      { kind: "Accounts", target: TARGET },
      true,
    );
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
