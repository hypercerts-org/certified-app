import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActionForm } from "./use-action-form";

type Values = { title: string };
type Answer = { ok: true } | { ok: false; message: string; fields?: Record<string, string> };

const action = vi.fn<(values: Values) => Promise<Answer>>();
const onDone = vi.fn<(result: { ok: true }, values: Values) => void>();

function TitleForm() {
  const form = useActionForm({ defaultValues: { title: "" }, action, onDone, lost: "No answer." });
  return (
    <form.AppForm>
      <form.Form>
        <form.FormError />
        <form.AppField
          name="title"
          validators={{ onDynamic: ({ value }) => (value ? undefined : "Add a title.") }}
        >
          {(field) => <field.TextField label="Title" />}
        </form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}

const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

beforeEach(() => {
  vi.resetAllMocks();
  render(<TitleForm />);
});

describe("useActionForm", () => {
  // Before, a field error from the server blocked the form until that field was edited.
  it("shows the server's errors, and sends the same values again", async () => {
    action
      .mockResolvedValueOnce({ ok: false, message: "Not saved.", fields: { title: "Taken." } })
      .mockResolvedValueOnce({ ok: true });
    await userEvent.type(screen.getByLabelText("Title"), "Trees");

    await save();
    expect(await screen.findByText("Not saved.")).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription(/Taken\./);
    expect(onDone).not.toHaveBeenCalled();

    await save();
    expect(action).toHaveBeenCalledTimes(2);
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ ok: true }, { title: "Trees" });
    expect(screen.queryByText("Not saved.")).not.toBeInTheDocument();
  });

  it("sends nothing while a field is wrong", async () => {
    await save();
    expect(await screen.findByText("Add a title.")).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  // Pressing Save leaves the field first. An error that came or went then would move the button
  // from under the pointer, and the click would be lost.
  it("doesn't check a field when it is left, only once sent and then as it changes", async () => {
    const title = screen.getByLabelText("Title");
    await userEvent.click(title);
    await userEvent.tab();
    expect(screen.queryByText("Add a title.")).not.toBeInTheDocument();

    await save();
    expect(await screen.findByText("Add a title.")).toBeVisible();
    await userEvent.type(title, "T");
    expect(title).toHaveFocus();
    expect(screen.queryByText("Add a title.")).not.toBeInTheDocument();
  });

  it("says so when no answer comes, and keeps what was typed", async () => {
    action.mockRejectedValue(new Error("offline"));
    await userEvent.type(screen.getByLabelText("Title"), "Trees");

    await save();
    expect(await screen.findByText("No answer.")).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("Trees");
  });
});
