// Reads an account's PDS email and verification status through
// `com.atproto.server.getSession`, paired with whether the answering PDS is
// Certified's own trusted PDS.

import "server-only";

import type { OAuthSession } from "@atproto/oauth-client-node";
import type { ActionFailure } from "@/actions/settings/types";
import { isEmail } from "@/lib/records/validate";
import { CERTIFIED_PDS_URL } from "./config";
import { callOAuthPds, type ElevatedScope } from "./elevated-session";
import { callElevated } from "./scope";

const GET_SESSION_NSID = "com.atproto.server.getSession";

export type AccountEmailInfo = {
  email: string | null;
  confirmed: boolean;
  trustedPds: boolean;
  handle: string | null;
};

function isTrustedPdsUrl(pdsUrl: string | null | undefined): boolean {
  if (!pdsUrl) return false;
  try {
    const pds = new URL(pdsUrl);
    const trusted = new URL(CERTIFIED_PDS_URL);
    return (
      pds.protocol === "https:" && trusted.protocol === "https:" && pds.origin === trusted.origin
    );
  } catch {
    return false;
  }
}

async function parseSessionResponse(
  response: Response,
): Promise<Omit<AccountEmailInfo, "trustedPds"> | null> {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as { email?: unknown; emailConfirmed?: unknown; handle?: unknown };
  const rawEmail = typeof record.email === "string" ? record.email.trim() : "";
  const email = rawEmail && isEmail(rawEmail) ? rawEmail : null;
  const rawHandle = typeof record.handle === "string" ? record.handle.trim() : "";
  return {
    email,
    confirmed: email !== null && record.emailConfirmed === true,
    handle: rawHandle || null,
  };
}

async function isTrustedSessionPds(session: OAuthSession, response: Response): Promise<boolean> {
  if (response.redirected && !isTrustedPdsUrl(response.url)) {
    return false;
  }
  try {
    const { aud } = await session.getTokenInfo(false);
    return isTrustedPdsUrl(aud);
  } catch {
    return false;
  }
}

/**
 * Reads the signed-in account's email, confirmation status, handle, and PDS
 * trust from `com.atproto.server.getSession`. Returns `null` on non-2xx or
 * unreadable responses.
 *
 * Security: any PDS can claim `emailConfirmed: true` for an arbitrary address.
 * Automated emails, notifications, or subscriber lookups must ONLY use `email`
 * when `confirmed && trustedPds`. Display-only views and editable form
 * suggestions may surface `email` without requiring `trustedPds`.
 */
export async function getAccountEmail(session: OAuthSession): Promise<AccountEmailInfo | null> {
  const response = await callOAuthPds(session, GET_SESSION_NSID);
  if (!response.ok) return null;
  const parsed = await parseSessionResponse(response);
  if (!parsed) return null;
  const trustedPds = await isTrustedSessionPds(session, response);
  return { ...parsed, trustedPds };
}

/**
 * Reads an account's email via an unlocked elevated PDS session (used by group
 * account settings). Automated emails or subscriber lookups must ONLY use
 * `email` when `confirmed && trustedPds`.
 */
export async function getElevatedAccountEmail(
  scope: ElevatedScope,
  fallbackError: string,
): Promise<{ ok: true; info: AccountEmailInfo } | ActionFailure> {
  const r = await callElevated(scope, GET_SESSION_NSID, fallbackError);
  if (!r.ok) return r;
  const parsed = await parseSessionResponse(r.response);
  if (!parsed) return { ok: false, message: fallbackError };
  return {
    ok: true,
    info: {
      ...parsed,
      trustedPds: isTrustedPdsUrl(r.response.url),
    },
  };
}
