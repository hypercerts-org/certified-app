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

/** From the field itself: clicking Save would leave it, which checks it anew. */
const pressEnter = () => userEvent.type(screen.getByLabelText("Title"), "{Enter}");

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

    await pressEnter();
    expect(await screen.findByText("Not saved.")).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription(/Taken\./);
    expect(onDone).not.toHaveBeenCalled();

    await pressEnter();
    expect(action).toHaveBeenCalledTimes(2);
    expect(onDone).toHaveBeenCalledExactlyOnceWith({ ok: true }, { title: "Trees" });
    expect(screen.queryByText("Not saved.")).not.toBeInTheDocument();
  });

  it("sends nothing while a field is wrong", async () => {
    await pressEnter();
    expect(await screen.findByText("Add a title.")).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it("says so when no answer comes, and keeps what was typed", async () => {
    action.mockRejectedValue(new Error("offline"));
    await userEvent.type(screen.getByLabelText("Title"), "Trees");

    await pressEnter();
    expect(await screen.findByText("No answer.")).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("Trees");
  });
});
