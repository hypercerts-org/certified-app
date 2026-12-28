import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LinkDialog from "./link-dialog";

describe("LinkDialog", () => {
  it("accepts a valid https URL and optional display text", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(<LinkDialog allowTextEdit onClose={onClose} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Add link" });
    const submitButton = within(dialog).getByRole("button", { name: "Add link" });

    await user.click(within(dialog).getByLabelText("URL (required)"));
    await user.paste("https://hypercerts.org/docs");
    await user.click(within(dialog).getByLabelText("Text"));
    await user.paste("Documentation");

    await user.click(submitButton);

    expect(onConfirm).toHaveBeenCalledWith({
      url: "https://hypercerts.org/docs",
      text: "Documentation",
    });
  });

  it("normalizes a bare domain to https:// on submit", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<LinkDialog allowTextEdit={false} onClose={vi.fn()} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Add link" });
    expect(within(dialog).queryByLabelText("Text")).not.toBeInTheDocument();

    await user.click(within(dialog).getByLabelText("URL (required)"));
    await user.paste("example.org/about");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));

    expect(onConfirm).toHaveBeenCalledWith({
      url: "https://example.org/about",
      text: "",
    });
  });

  it("rejects unsafe schemes (javascript: and data:) with validation feedback", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<LinkDialog allowTextEdit={false} onClose={vi.fn()} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Add link" });
    const urlInput = within(dialog).getByLabelText("URL (required)");
    const submitButton = within(dialog).getByRole("button", { name: "Add link" });

    await user.click(urlInput);
    await user.paste("javascript:alert(1)");
    await user.click(submitButton);

    expect(
      within(dialog).getByText("Enter a valid website URL (for example, example.com)."),
    ).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    // The error goes as soon as the address is a good one, and comes back with the next bad one.
    await user.clear(urlInput);
    await user.paste("https://example.com");
    expect(
      within(dialog).queryByText("Enter a valid website URL (for example, example.com)."),
    ).not.toBeInTheDocument();

    await user.clear(urlInput);
    await user.paste("data:text/html,<script>alert(1)</script>");
    await user.click(submitButton);

    expect(
      within(dialog).getByText("Enter a valid website URL (for example, example.com)."),
    ).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("allows removing an existing link or canceling in edit mode", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(
      <LinkDialog
        initialUrl="https://example.com"
        initialText="Example"
        allowTextEdit={false}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Edit link" });
    expect(within(dialog).getByRole("button", { name: "Update" })).toBeEnabled();

    await user.click(within(dialog).getByRole("button", { name: "Remove link" }));
    expect(onConfirm).toHaveBeenCalledWith({ url: "", text: "" });

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
