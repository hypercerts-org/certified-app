import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  getUser: vi.fn(),
  store: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});
vi.mock("@/lib/auth/dal", () => ({
  getUser: mocks.getUser,
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/lib/auth/valkey", () => ({
  store: mocks.store,
  storeKey: (k: string) => `test:${k}`,
}));
vi.mock("@/lib/log", () => ({ logError: mocks.logError }));

const { POST } = await import("./route");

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
  mocks.store.mockResolvedValue([1]);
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
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it("rejects oversized payloads with 413", async () => {
    const res = await POST(makeRequest({ kind: "idea", message: "x".repeat(20_000) }));
    expect(res.status).toBe(413);
    expect(mocks.store).not.toHaveBeenCalled();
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
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it("returns 503 when Valkey is unavailable instead of 429 rate-limited", async () => {
    mocks.store.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const res = await POST(makeRequest({ kind: "bug", message: "Valkey outage test." }));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("rate-limits abusive bursts with 429", async () => {
    mocks.store.mockResolvedValueOnce([6]);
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
