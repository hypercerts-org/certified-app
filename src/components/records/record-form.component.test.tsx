import { renderWithQuery } from "@test/render";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRecordForm } from "./record-form";

type PublishResult = Awaited<ReturnType<Parameters<typeof useRecordForm>[0]["publish"]>>;

const mocks = {
  push: vi.fn<(href: string) => void>(),
  toast: vi.fn<(message: string) => void>(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: (message: string) => mocks.toast(message),
}));

function TestRecordForm({
  publish,
  lost = "We couldn't confirm whether your draft was saved. Reload to check.",
  cancelHref = "/workspace",
  editing = false,
}: {
  publish: (values: { title: string; summary: string }) => Promise<PublishResult>;
  lost?: string;
  cancelHref?: string;
  editing?: boolean;
}) {
  const form = useRecordForm({
    defaultValues: { title: "", summary: "" },
    publish,
    lost,
  });

  return (
    <form.AppForm>
      <form.Form>
        <form.AppField
          name="title"
          validators={{
            onDynamic: ({ value }) => (value.trim() ? undefined : "Add a title."),
          }}
        >
          {(field) => <field.TextField label="Title" />}
        </form.AppField>
        <form.AppField name="summary">
          {(field) => <field.TextField label="Summary" />}
        </form.AppField>
        <form.PublishBar
          label={editing ? "Save changes" : "Publish"}
          cancelHref={cancelHref}
          labels={{ title: "Title", summary: "Summary" }}
          editing={editing}
        />
      </form.Form>
    </form.AppForm>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("useRecordForm", () => {
  it("blocks concurrent double-submit while publish is still pending", async () => {
    let resolvePublish!: (value: PublishResult) => void;
    const publish = vi.fn(
      () =>
        new Promise<PublishResult>((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const { user } = renderWithQuery(<TestRecordForm publish={publish} />);
    const titleInput = screen.getByLabelText("Title");
    await user.type(titleInput, "Watershed restoration");

    const submitButton = screen.getByRole("button", { name: "Publish" });
    // Twice before the first has even been checked, then again while it is on its way.
    fireEvent.click(submitButton);
    fireEvent.submit(titleInput.closest("form") as HTMLFormElement);
    // Fields are checked asynchronously: a second publish would only start after that.
    await act(async () => {});
    fireEvent.submit(titleInput.closest("form") as HTMLFormElement);
    await act(async () => {});

    expect(publish).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePublish({ ok: true, href: "/records/1", done: "Published", indexed: false });
    });
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(mocks.toast).toHaveBeenCalledWith("Published. It may take a moment to appear.");
    expect(mocks.push).toHaveBeenCalledWith("/records/1");
  });

  it("renders the unknown-outcome message on a rejected publish without wiping user input", async () => {
    const publish = vi.fn().mockRejectedValue(new Error("network drop"));
    const lost = "We couldn't confirm whether the record was saved. Reload before trying again.";

    const { user } = renderWithQuery(<TestRecordForm publish={publish} lost={lost} />);
    await user.type(screen.getByLabelText("Title"), "Community forest");
    await user.type(screen.getByLabelText("Summary"), "Two thousand trees planted.");

    await user.click(screen.getByRole("button", { name: "Publish" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(lost);
    expect(screen.getByLabelText("Title")).toHaveValue("Community forest");
    expect(screen.getByLabelText("Summary")).toHaveValue("Two thousand trees planted.");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("maps server result.fields errors onto fields and clears them on retry", async () => {
    const publish = vi
      .fn<(values: { title: string; summary: string }) => Promise<PublishResult>>()
      .mockResolvedValueOnce({
        ok: false,
        message: "Check the highlighted fields.",
        fields: { summary: "Summary contains a disallowed link." },
      })
      .mockResolvedValueOnce({ ok: true, href: "/records/2", done: "Saved" });

    const { user } = renderWithQuery(<TestRecordForm publish={publish} />);
    await user.type(screen.getByLabelText("Title"), "Clean river");
    await user.click(screen.getByRole("button", { name: "Publish" }));

    expect(await screen.findByText("Summary contains a disallowed link.")).toBeInTheDocument();
    expect(screen.getByText("Check the highlighted fields.")).toBeInTheDocument();

    // Retrying clears the previous server onSubmit error and calls publish again.
    await user.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.queryByText("Summary contains a disallowed link.")).not.toBeInTheDocument();
    expect(publish).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledWith("/records/2");
  });

  it("prompts ConfirmDialog when canceling a dirty draft and leaves immediately when clean", async () => {
    const publish = vi.fn<() => Promise<PublishResult>>();
    const { user, unmount } = renderWithQuery(
      <TestRecordForm publish={publish} cancelHref="/work" />,
    );

    // Clean form cancels immediately without prompting.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.push).toHaveBeenCalledWith("/work");
    expect(screen.queryByText("Discard this draft?")).not.toBeInTheDocument();

    mocks.push.mockClear();
    unmount();

    const dirty = renderWithQuery(<TestRecordForm publish={publish} cancelHref="/work" />);
    await dirty.user.type(screen.getByLabelText("Title"), "Unsaved work");
    await dirty.user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByText("Discard this draft?")).toBeInTheDocument();
    await dirty.user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Title")).toHaveValue("Unsaved work");

    await dirty.user.click(screen.getByRole("button", { name: "Cancel" }));
    await dirty.user.click(await screen.findByRole("button", { name: "Discard" }));
    expect(mocks.push).toHaveBeenCalledWith("/work");
  });
});
