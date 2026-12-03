import { connection, type NextRequest } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/api-response";
import { getUser } from "@/lib/auth/dal";
import { logError } from "@/lib/log";

const VALID_KINDS = new Set(["bug", "idea", "other"]);
const MAX_MESSAGE = 4_000;
const MIN_MESSAGE = 5;
const MAX_EMAIL = 254;
const MAX_PAGE = 500;
const WEBHOOK_TIMEOUT_MS = 6_000;

function validWebhookUrl(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol === "https:" || ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Receives in-app feedback submissions from the Send feedback dialog.
 * Attaches the signed-in account DID when present, logs the structured payload,
 * and forwards it to `FEEDBACK_WEBHOOK_URL` when configured.
 */
export async function POST(request: NextRequest) {
  await connection();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "InvalidBody", message: "Invalid feedback payload." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const kind =
    typeof record?.kind === "string" && VALID_KINDS.has(record.kind) ? record.kind : null;
  const message = typeof record?.message === "string" ? record.message.trim() : "";
  const email = typeof record?.email === "string" ? record.email.trim() : "";
  const page = typeof record?.page === "string" ? record.page.trim() : "";

  if (!kind) {
    return Response.json(
      { error: "InvalidKind", message: "Choose a feedback type." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (message.length < MIN_MESSAGE) {
    return Response.json(
      { error: "MessageTooShort", message: "Please include a few more details." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (message.length > MAX_MESSAGE) {
    return Response.json(
      { error: "MessageTooLong", message: `Keep feedback under ${MAX_MESSAGE} characters.` },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (email && (email.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return Response.json(
      { error: "InvalidEmail", message: "Enter a valid email address or leave it blank." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let actorDid: string | null = null;
  try {
    actorDid = (await getUser())?.did ?? null;
  } catch {
    // Feedback still works if session lookup is unavailable.
  }

  const payload = {
    kind,
    message,
    email: email || null,
    page: page?.startsWith("/") ? page.slice(0, MAX_PAGE) : null,
    actorDid,
    submittedAt: new Date().toISOString(),
  };

  const webhook = validWebhookUrl(process.env.FEEDBACK_WEBHOOK_URL);
  if (webhook) {
    try {
      const res = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: `[${kind.toUpperCase()}] ${message}${payload.page ? `\nPage: ${payload.page}` : ""}${payload.actorDid ? `\nAccount: ${payload.actorDid}` : ""}${payload.email ? `\nReply to: ${payload.email}` : ""}`,
          feedback: payload,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      if (!res.ok) {
        logError("[feedback] webhook returned non-2xx", new Error(`HTTP ${res.status}`), {
          kind,
        });
        return Response.json(
          {
            error: "DeliveryFailed",
            message: "Couldn't send feedback right now. Please try again.",
          },
          { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
        );
      }
    } catch (err) {
      logError("[feedback] webhook delivery failed", err, { kind });
      return Response.json(
        { error: "DeliveryFailed", message: "Couldn't send feedback right now. Please try again." },
        { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
  } else {
    console.info("[feedback] submission", JSON.stringify(payload));
  }

  return Response.json({ ok: true }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
