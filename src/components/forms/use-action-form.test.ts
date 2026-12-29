// A refused form can be sent again as it is; before, a field error from the
// server blocked it until that field was edited.
import { FieldApi } from "@tanstack/react-form";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { submitForm } from "./form-parts";
import { useActionForm } from "./use-action-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

type Answer = { ok: true } | { ok: false; message: string; fields?: Record<string, string> };

type Options = Parameters<typeof useActionForm<{ title: string }, { ok: true }>>[0];
type TitleForm = ReturnType<typeof useActionForm<{ title: string }, { ok: true }>>;

function Capture({ options, onForm }: { options: Options; onForm: (form: TitleForm) => void }) {
  onForm(useActionForm(options));
  return null;
}

/** A form with one field, whose server gives `answers` in turn. */
function formAnswered(...answers: Answer[]) {
  const action = vi.fn(async (_: { title: string }) => answers.shift() as Answer);
  const onDone = vi.fn();
  const options = { defaultValues: { title: "" }, action, onDone, lost: "No answer." };
  const forms: TitleForm[] = [];
  const onForm = (form: TitleForm) => forms.push(form);
  renderToStaticMarkup(createElement(Capture, { options, onForm }));
  const [form] = forms;
  form.mount();
  const title = new FieldApi({
    form,
    name: "title",
    validators: { onDynamic: ({ value }) => (value ? undefined : "Add a title.") },
  });
  title.mount();
  return { action, onDone, form, title, submit: () => submitForm(form as never) };
}

it("shows the server's errors, and sends the same values again", async () => {
  const refused = {
    ok: false as const,
    message: "Not saved.",
    fields: { title: "Taken.", x: "?" },
  };
  const { action, onDone, form, title, submit } = formAnswered(refused, { ok: true });
  title.handleChange("Trees");

  await submit();
  expect(form.state.errorMap.onSubmit).toBe("Not saved.");
  expect(title.state.meta.errors).toEqual(["Taken."]);

  await submit();
  expect(action).toHaveBeenCalledTimes(2);
  expect(onDone).toHaveBeenCalledWith({ ok: true }, { title: "Trees" });
});

it("sends nothing while a field is wrong", async () => {
  const { action, title, submit } = formAnswered({ ok: true });
  await submit();
  expect(action).not.toHaveBeenCalled();
  expect(title.state.meta.errors).toEqual(["Add a title."]);
});

// Pressing Save leaves the field first: an error coming or going then would move
// the button from under the pointer, and the click would be lost.
it("doesn't check a field when it is left, only once sent and then as it changes", async () => {
  const { title, submit } = formAnswered();
  title.handleBlur();
  expect(title.state.meta.errors).toEqual([]);

  await submit();
  expect(title.state.meta.errors).toEqual(["Add a title."]);
  title.handleChange("Trees");
  expect(title.state.meta.errors).toEqual([]);
});

it("says so when no answer comes", async () => {
  const { action, form, title, submit } = formAnswered();
  action.mockRejectedValue(new Error("offline"));
  title.handleChange("Trees");
  await submit();
  expect(form.state.errorMap.onSubmit).toBe("No answer.");
});
