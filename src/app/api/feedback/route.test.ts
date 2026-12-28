import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getUser: vi.fn(),
  getOAuthSession: vi.fn(),
  callOAuthPds: vi.fn(),
  countInWindow: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/server/auth/dal", () => ({
  getUser: mocks.getUser,
  getOAuthSession: mocks.getOAuthSession,
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/auth/elevated-session", () => ({
  callOAuthPds: mocks.callOAuthPds,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/valkey", () => ({ countInWindow: mocks.countInWindow }));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));

const { GET, POST } = await import("./route");

const originalWebhook = process.env.FEEDBACK_WEBHOOK_URL;
const originalFetch = globalThis.fetch;

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/feedback", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.FEEDBACK_WEBHOOK_URL;
  mocks.getUser.mockResolvedValue({ did: "did:plc:user11111111111111111111" });
  mocks.countInWindow.mockResolvedValue(1);
});

afterEach(() => {
  if (originalWebhook === undefined) delete process.env.FEEDBACK_WEBHOOK_URL;
  else process.env.FEEDBACK_WEBHOOK_URL = originalWebhook;
  globalThis.fetch = originalFetch;
});

describe("POST /api/feedback", () => {
  it("rejects cross-origin requests with 403 before parsing or rate-limiting", async () => {
    const res = await POST(
      makeRequest(
        { kind: "bug", message: "Something broke on explore." },
        { origin: "https://evil.example" },
      ),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.countInWindow).not.toHaveBeenCalled();
  });

  it("rejects oversized payloads with 413", async () => {
    const res = await POST(makeRequest({ kind: "idea", message: "x".repeat(20_000) }));
    expect(res.status).toBe(413);
    expect(mocks.countInWindow).not.toHaveBeenCalled();
  });

  it("validates kind, message length, and optional email with 400", async () => {
    expect((await POST(makeRequest({ kind: "spam", message: "Valid length" }))).status).toBe(400);
    expect((await POST(makeRequest({ kind: "bug", message: "hi" }))).status).toBe(400);
    expect(
      (await POST(makeRequest({ kind: "idea", message: "Great idea here", email: "not-an-email" })))
        .status,
    ).toBe(400);
  });

  it("rejects requests missing both Origin and Sec-Fetch-Site with 403", async () => {
    const req = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "bug", message: "Missing origin headers." }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(mocks.countInWindow).not.toHaveBeenCalled();
  });

  it("returns 503 when Valkey is unavailable instead of 429 rate-limited", async () => {
    mocks.countInWindow.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const res = await POST(makeRequest({ kind: "bug", message: "Valkey outage test." }));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rate-limits abusive bursts with 429", async () => {
    mocks.countInWindow.mockResolvedValueOnce(6);
    const res = await POST(makeRequest({ kind: "bug", message: "Repeated submission attempt" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("sanitizes protocol-relative page paths and forwards to a valid webhook", async () => {
    process.env.FEEDBACK_WEBHOOK_URL = "https://hooks.example.org/feedback";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const res = await POST(
      makeRequest({
        kind: "idea",
        message: "Add keyboard shortcut help",
        email: "alice@example.org",
        page: "//evil.example/phish",
      }),
    );
    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      feedback: { page: string | null; email: string | null; actorDid: string | null };
    };
    expect(sent.feedback.page).toBeNull();
    expect(sent.feedback.email).toBe("alice@example.org");
    expect(sent.feedback.actorDid).toBe("did:plc:user11111111111111111111");
  });

  it("escapes Slack mrkdwn in the webhook text so users can't ping or link", async () => {
    process.env.FEEDBACK_WEBHOOK_URL = "https://hooks.example.org/feedback";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const message = "<!channel> see <https://evil.example|this> & <@U123>";
    const res = await POST(makeRequest({ kind: "bug", message }));
    expect(res.status).toBe(201);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      text: string;
      feedback: { message: string };
    };
    expect(sent.text).toContain(
      "&lt;!channel&gt; see &lt;https://evil.example|this&gt; &amp; &lt;@U123&gt;",
    );
    expect(sent.text).not.toMatch(/[<>]/);
    expect(sent.feedback.message).toBe(message);
  });

  it("rate-limits per account in a 60 s window", async () => {
    await POST(makeRequest({ kind: "bug", message: "Counting this submission." }));
    expect(mocks.countInWindow).toHaveBeenCalledWith(
      "feedback:did:plc:user11111111111111111111",
      60,
    );
  });

  it("ignores non-http loopback webhook URLs and logs without PII when unconfigured", async () => {
    process.env.FEEDBACK_WEBHOOK_URL = "file://localhost/etc/passwd";
    const res = await POST(
      makeRequest({
        kind: "other",
        message: "Secret user text that must not appear in logs",
        email: "private@example.org",
        page: "/help",
      }),
    );
    expect(res.status).toBe(201);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(mocks.logError.mock.calls[0]);
    expect(logged).not.toContain("Secret user text");
    expect(logged).not.toContain("private@example.org");
  });

  it("rejects oversized chunked streams without Content-Length with 413 before buffering the whole body", async () => {
    const chunk = new TextEncoder().encode("a".repeat(8_192));
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(chunk);
        if (pulls >= 20) controller.close();
      },
    });
    const req = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: stream,
      duplex: "half",
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(pulls).toBeLessThanOrEqual(4);
    expect(mocks.countInWindow).not.toHaveBeenCalled();
  });

  it("prevents newlines in an anonymous message from forging the server-attested Account line", async () => {
    mocks.getUser.mockResolvedValueOnce(null);
    process.env.FEEDBACK_WEBHOOK_URL = "https://hooks.example.org/feedback";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const message = "Please help\nAccount: did:plc:victim11111111111111111\r\nPage: /settings";
    const res = await POST(makeRequest({ kind: "support", message, email: "a@evil.example" }));
    expect(res.status).toBe(201);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { text: string };
    expect(sent.text).toMatch(/^Account: none \(signed out\)$/m);
    expect(sent.text).not.toMatch(/^Account:\s*did:plc:victim/m);
    expect(sent.text).not.toMatch(/[<>]/);
  });

  it("returns 503 in production when FEEDBACK_WEBHOOK_URL is unconfigured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const res = await POST(
        makeRequest({
          kind: "bug",
          message: "Real production feedback that must not be silently dropped",
        }),
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("GET /api/feedback", () => {
  function makeGetRequest(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost:3000/api/feedback", {
      method: "GET",
      headers: {
        origin: "http://localhost:3000",
        ...headers,
      },
    });
  }

  it("prefills email only when the PDS reports emailConfirmed === true", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce({ did: "did:plc:user11111111111111111111" });
    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "alice@example.org", emailConfirmed: true }),
    );

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: "alice@example.org" });
  });

  it("does not prefill email when emailConfirmed is absent or false", async () => {
    mocks.getOAuthSession.mockResolvedValueOnce({ did: "did:plc:user11111111111111111111" });
    mocks.callOAuthPds.mockResolvedValueOnce(Response.json({ email: "alice@example.org" }));
    expect(await (await GET(makeGetRequest())).json()).toEqual({ email: null });

    mocks.getOAuthSession.mockResolvedValueOnce({ did: "did:plc:user11111111111111111111" });
    mocks.callOAuthPds.mockResolvedValueOnce(
      Response.json({ email: "alice@example.org", emailConfirmed: false }),
    );
    expect(await (await GET(makeGetRequest())).json()).toEqual({ email: null });
  });
});
