import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import EmbedDialog from "./embed-dialog";

describe("EmbedDialog", () => {
  it("accepts a YouTube watch URL and confirms the privacy-enhanced embed URL", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<EmbedDialog open onClose={vi.fn()} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Embed video" });
    const embedButton = within(dialog).getByRole("button", { name: "Embed" });
    expect(embedButton).toBeDisabled();
    expect(
      within(dialog).getByText("Paste a YouTube or Vimeo link to embed it in your description."),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByLabelText("YouTube or Vimeo URL"));
    await user.paste("https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    expect(within(dialog).getByText("Recognized as youtube.")).toBeInTheDocument();
    expect(embedButton).toBeEnabled();

    await user.click(embedButton);

    expect(onConfirm).toHaveBeenCalledWith({
      url: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      aspectRatio: { width: 16, height: 9 },
    });
  });

  it("accepts a Vimeo URL and confirms the do-not-track player embed URL", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<EmbedDialog open onClose={vi.fn()} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Embed video" });
    await user.click(within(dialog).getByLabelText("YouTube or Vimeo URL"));
    await user.paste("https://vimeo.com/123456789");

    expect(within(dialog).getByText("Recognized as vimeo.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Embed" }));

    expect(onConfirm).toHaveBeenCalledWith({
      url: "https://player.vimeo.com/video/123456789?dnt=1",
      aspectRatio: { width: 16, height: 9 },
    });
  });

  it("uses vertical 9:16 aspect ratio for YouTube Shorts", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<EmbedDialog open onClose={vi.fn()} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Embed video" });
    await user.click(within(dialog).getByLabelText("YouTube or Vimeo URL"));
    await user.paste("https://youtube.com/shorts/dQw4w9WgXcQ");
    await user.click(within(dialog).getByRole("button", { name: "Embed" }));

    expect(onConfirm).toHaveBeenCalledWith({
      url: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      aspectRatio: { width: 9, height: 16 },
    });
  });

  it("rejects disallowed hosts and unsafe URLs with clear error feedback", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(<EmbedDialog open onClose={onClose} onConfirm={onConfirm} />);

    const dialog = screen.getByRole("dialog", { name: "Embed video" });
    const input = within(dialog).getByLabelText("YouTube or Vimeo URL");
    const embedButton = within(dialog).getByRole("button", { name: "Embed" });

    await user.click(input);
    await user.paste("https://evil.example.com/watch?v=dQw4w9WgXcQ");

    expect(
      within(dialog).getByText("Doesn't look like a supported YouTube or Vimeo URL."),
    ).toBeInTheDocument();
    expect(embedButton).toBeDisabled();

    await user.keyboard("{Enter}");
    expect(onConfirm).not.toHaveBeenCalled();

    await user.clear(input);
    await user.paste("javascript:alert(1)");
    expect(
      within(dialog).getByText("Doesn't look like a supported YouTube or Vimeo URL."),
    ).toBeInTheDocument();
    expect(embedButton).toBeDisabled();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
