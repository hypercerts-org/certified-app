// /api/feedback: GET looks up your email to fill in the form, POST sends the
// message to our Slack webhook.

import { unstable_rethrow } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { isEmail, toReturnPath } from "@/lib/records/validate";
import { getOAuthSession, getUser, SessionUnavailableError } from "@/server/auth/dal";
import { callOAuthPds } from "@/server/auth/elevated-session";
import { escapeSlackText } from "@/server/external/slack";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";
import { getClientIp } from "@/server/http/client-ip";
import { PayloadTooLargeError, readTextBody } from "@/server/http/request-body";
import { isSameOrigin } from "@/server/http/same-origin";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import { countInWindow } from "@/server/valkey";

const VALID_KINDS = new Set(["feedback", "support", "bug", "idea", "other"]);
const MAX_BODY_BYTES = 16_384;
const MAX_MESSAGE = 4_000;
const MIN_MESSAGE = 5;
const MAX_PAGE = 500;
const MAX_PER_MINUTE = 5;
const WEBHOOK_TIMEOUT_MS = 6_000;

function parseWebhookUrl(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname))
    ) {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

async function consumeFeedbackLimit(subject: string): Promise<"ok" | "limited" | "unavailable"> {
  try {
    return (await countInWindow(`feedback:${subject}`, 60)) <= MAX_PER_MINUTE ? "ok" : "limited";
  } catch (err) {
    logError("[feedback] rate limit check failed", err);
    return "unavailable";
  }
}

/**
 * The webhook message: `FEEDBACK_WEBHOOK_URL` is a Slack incoming webhook,
 * which reads `text` as mrkdwn, so every value from the request is escaped.
 * Server-attested metadata sits at the top and every line of the user's
 * message is indented beneath `Message:`, so newlines in the message cannot
 * forge `Account:` / `Page:` / `Reply to:` lines.
 */
function formatFeedback(feedback: {
  kind: string;
  message: string;
  email: string | null;
  page: string | null;
  actorDid: string | null;
}): string {
  const lines = [
    `[${feedback.kind.toUpperCase()}]`,
    `Account: ${feedback.actorDid ?? "none (signed out)"}`,
  ];
  if (feedback.page) lines.push(`Page: ${feedback.page}`);
  if (feedback.email) lines.push(`Reply to: ${feedback.email}`);
  const messageLines = feedback.message.split(/\r\n|\r|\n|\u2028|\u2029/);
  lines.push("Message:", ...messageLines.map((line) => `  ${line}`));
  return escapeSlackText(lines.join("\n"));
}

/**
 * Best-effort lookup of the signed-in account's PDS email to pre-fill the
 * "Send us a message" dialog without making public pages dynamic.
 *
 * PDS-reported email is only an editable form suggestion here; treat it as
 * unverified for automated email delivery unless `emailConfirmed === true` and
 * the PDS is trusted (`CERTIFIED_PDS_URL`).
 */
export async function GET(request: NextRequest) {
  await connection();
  if (!isSameOrigin(request)) {
    return Response.json(
      { error: "Forbidden", message: "Cross-origin requests are not allowed." },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let email: string | null = null;
  try {
    const session = await getOAuthSession();
    if (session) {
      const response = await callOAuthPds(session, "com.atproto.server.getSession");
      if (response.ok) {
        const account = (await response.json()) as {
          email?: unknown;
          emailConfirmed?: unknown;
        } | null;
        if (
          account?.emailConfirmed === true &&
          typeof account.email === "string" &&
          isEmail(account.email.trim())
        ) {
          email = account.email.trim();
        }
      }
    }
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[feedback] email prefill lookup failed", err);
    }
  }

  return Response.json({ email }, { headers: PRIVATE_NO_STORE_HEADERS });
}

/**
 * Receives in-app feedback submissions from the Send feedback dialog.
 * Allows both signed-in and public `/help` visitors with same-origin and
 * Valkey rate-limit guards, attaches the signed-in account DID when present,
 * and forwards submissions to `FEEDBACK_WEBHOOK_URL` when configured.
 */
export async function POST(request: NextRequest) {
  await connection();
  if (!isSameOrigin(request)) {
    return Response.json(
      { error: "Forbidden", message: "Cross-origin feedback requests are not allowed." },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    const raw = await readTextBody(request, MAX_BODY_BYTES);
    body = JSON.parse(raw);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return Response.json(
        { error: "PayloadTooLarge", message: "Feedback payload is too large." },
        { status: 413, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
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
  const rawPage = typeof record?.page === "string" ? record.page.trim() : "";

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
  if (email && !isEmail(email)) {
    return Response.json(
      { error: "InvalidEmail", message: "Enter a valid email address or leave it blank." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let actorDid: string | null = null;
  try {
    actorDid = (await getUser())?.did ?? null;
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[feedback] session lookup failed", err);
    }
  }

  const rateLimitSubject = actorDid ?? `ip:${getClientIp(request.headers)}`;
  const rateLimit = await consumeFeedbackLimit(rateLimitSubject);
  if (rateLimit === "limited") {
    return Response.json(
      {
        error: "RateLimited",
        message: "Too many submissions. Please wait a minute and try again.",
      },
      { status: 429, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (rateLimit === "unavailable") {
    return Response.json(
      {
        error: "Unavailable",
        message: "Couldn't send feedback right now. Please try again.",
      },
      { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const safePage = rawPage && toReturnPath(rawPage) === rawPage ? rawPage.slice(0, MAX_PAGE) : null;

  const payload = {
    kind,
    message,
    email: email || null,
    page: safePage,
    actorDid,
    submittedAt: new Date().toISOString(),
  };

  const webhook = parseWebhookUrl(process.env.FEEDBACK_WEBHOOK_URL);
  if (webhook) {
    try {
      const response = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: formatFeedback(payload),
          feedback: payload,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      if (!response.ok) {
        logError("[feedback] webhook returned non-2xx", new Error(`HTTP ${response.status}`), {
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
    logError(
      "[feedback] FEEDBACK_WEBHOOK_URL is not configured",
      new Error("Webhook unconfigured"),
      {
        kind,
        hasPage: Boolean(payload.page),
        signedIn: Boolean(actorDid),
      },
    );
    if (process.env.NODE_ENV === "production") {
      return Response.json(
        {
          error: "NotConfigured",
          message: "Feedback isn't available right now. Please try again later.",
        },
        { status: 503, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
  }

  await trackServerEvent("Send feedback", {
    props: { kind },
    path: safePage ?? "/help",
    headers: request.headers,
  });
  return Response.json({ ok: true }, { status: 201, headers: PRIVATE_NO_STORE_HEADERS });
}
