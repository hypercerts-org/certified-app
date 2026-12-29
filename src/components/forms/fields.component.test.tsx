import { fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { expect, it, vi } from "vitest";
import { useActionForm } from "./use-action-form";

vi.mock("@/components/ui/image-crop-dialog", () => ({
  ImageCropDialog: () => <p>Crop the image</p>,
}));

function PictureForm() {
  const form = useActionForm({
    defaultValues: { title: "", picture: null as Blob | null },
    action: async () => ({ ok: true as const }),
    onDone: () => {},
    lost: "",
  });
  return (
    <form.AppForm>
      <form.AppField name="title">{(field) => <field.TextField label="Title" />}</form.AppField>
      <form.AppField name="picture">
        {(field) => (
          <field.ImageField label="Picture" limits={{ accept: ["image/png"], maxSize: null }} />
        )}
      </form.AppField>
    </form.AppForm>
  );
}

// The cropper loads when it is first needed. Without a boundary of its own, React would put the
// page's skeleton in place of the whole form meanwhile.
it("keeps the form in view while the cropper loads", async () => {
  const { container } = render(
    <Suspense fallback={<p>Loading the page</p>}>
      <PictureForm />
    </Suspense>,
  );
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(["x"], "a.png", { type: "image/png" })] },
  });

  expect(screen.queryByText("Loading the page")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toBeVisible();
  expect(await screen.findByText("Crop the image")).toBeInTheDocument();
});
