import { renderWithQuery } from "@test/render";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackButton } from "./feedback-dialog";

const mockToastSuccess = vi.fn();

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => mockToastSuccess(...args),
  }),
}));

function stubFeedbackFetch(options: {
  prefillEmail?: string | null;
  postResponse?: () => Promise<Response> | Response;
}) {
  const postCalls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    if (url === "/api/feedback" && method === "GET") {
      return new Response(JSON.stringify({ email: options.prefillEmail ?? null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url === "/api/feedback" && method === "POST") {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      postCalls.push({ url, body: parsed });
      if (options.postResponse) return await options.postResponse();
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("Not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, postCalls };
}

beforeEach(() => {
  mockToastSuccess.mockReset();
  window.history.replaceState(null, "", "/projects/watershed");
});

describe("FeedbackButton and FeedbackDialog", () => {
  it("opens the dialog and rejects messages that are too short without calling POST /api/feedback", async () => {
    const { postCalls } = stubFeedbackFetch({ prefillEmail: null });
    const { user } = renderWithQuery(<FeedbackButton />);

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    const dialog = screen.getByRole("dialog", { name: "Send us a message" });

    // Whitespace-only or very short message fails the 5-character minimum.
    const messageInput = within(dialog).getByLabelText("Message");
    await user.type(messageInput, "hi");
    await user.click(within(dialog).getByRole("button", { name: "Send message" }));

    expect(within(dialog).getByText("Please include a few more details.")).toBeInTheDocument();
    expect(postCalls).toHaveLength(0);

    // Editing the message clears the inline validation error.
    await user.type(messageInput, " there");
    expect(
      within(dialog).queryByText("Please include a few more details."),
    ).not.toBeInTheDocument();
  });

  it("prefills account email, submits JSON payload to /api/feedback, closes dialog, and confirms", async () => {
    const { postCalls } = stubFeedbackFetch({ prefillEmail: "alice@example.org" });
    const { user } = renderWithQuery(<FeedbackButton />);

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    const dialog = screen.getByRole("dialog", { name: "Send us a message" });

    // Email prefills asynchronously from GET /api/feedback.
    const emailInput = await within(dialog).findByDisplayValue("alice@example.org");
    expect(emailInput).toBeInTheDocument();

    await user.click(within(dialog).getByRole("radio", { name: "Bug" }));
    await user.click(within(dialog).getByLabelText("Message"));
    await user.paste("Clicking save on the project page hangs.");
    await user.click(within(dialog).getByRole("button", { name: "Send message" }));

    expect(postCalls).toHaveLength(1);
    expect(postCalls[0].body).toEqual({
      kind: "bug",
      message: "Clicking save on the project page hangs.",
      email: "alice@example.org",
      page: "/projects/watershed",
    });
    expect(screen.queryByRole("dialog", { name: "Send us a message" })).not.toBeInTheDocument();
    expect(mockToastSuccess).toHaveBeenCalledWith("Thanks for your message.");
  });

  it("omits the current page when the user unchecks 'Include current page'", async () => {
    const { postCalls } = stubFeedbackFetch({ prefillEmail: null });
    const { user } = renderWithQuery(<FeedbackButton />);

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    const dialog = screen.getByRole("dialog", { name: "Send us a message" });

    await user.click(within(dialog).getByLabelText("Message"));
    await user.paste("Love the new timeline filters!");
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: "Include current page (/projects/watershed)",
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Send message" }));

    expect(postCalls).toHaveLength(1);
    expect(postCalls[0].body).toEqual({
      kind: "feedback",
      message: "Love the new timeline filters!",
    });
  });

  it("displays the server error message and stays open on HTTP failure", async () => {
    stubFeedbackFetch({
      prefillEmail: null,
      postResponse: () =>
        new Response(JSON.stringify({ message: "Too many messages. Try again later." }), {
          status: 429,
          headers: { "content-type": "application/json" },
        }),
    });
    const { user } = renderWithQuery(<FeedbackButton />);

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    const dialog = screen.getByRole("dialog", { name: "Send us a message" });

    await user.click(within(dialog).getByLabelText("Message"));
    await user.paste("Something broke when loading my profile.");
    await user.click(within(dialog).getByRole("button", { name: "Send message" }));

    expect(
      await within(dialog).findByText("Too many messages. Try again later."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Send us a message" })).toBeInTheDocument();
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("displays a fallback error message when the network request throws", async () => {
    stubFeedbackFetch({
      prefillEmail: null,
      postResponse: () => Promise.reject(new Error("connection reset")),
    });
    const { user } = renderWithQuery(<FeedbackButton />);

    await user.click(screen.getByRole("button", { name: "Send feedback" }));
    const dialog = screen.getByRole("dialog", { name: "Send us a message" });

    await user.click(within(dialog).getByLabelText("Message"));
    await user.paste("Reporting a crash during export.");
    await user.click(within(dialog).getByRole("button", { name: "Send message" }));

    expect(
      await within(dialog).findByText("Couldn't send your message right now. Please try again."),
    ).toBeInTheDocument();
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });
});
