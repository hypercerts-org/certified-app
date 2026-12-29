"use server";

// Server Actions for ATProto App Passwords (personal elevated PDS session).

import { callElevated, runWithScope } from "@/server/auth/scope";
import { parseInput, text } from "@/server/hypercerts/write/action-input";
import type { ActionFailure, AppPasswordInfo, CreatedAppPassword, SimpleResult } from "./types";

const MAX_APP_PW_NAME = 100;

/** The existing ATProto app passwords, via the caller's elevated session. */
export async function getPersonalAppPasswords(): Promise<
  { ok: true; passwords: AppPasswordInfo[] } | ActionFailure
> {
  return runWithScope(
    { kind: "personal" },
    "getPersonalAppPasswords",
    "Couldn't load your app passwords right now.",
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.listAppPasswords",
        "Couldn't load your app passwords.",
      );
      if (!answer.ok) return answer;
      const body = (await answer.response.json()) as { passwords?: AppPasswordInfo[] };
      return { ok: true, passwords: Array.isArray(body.passwords) ? body.passwords : [] };
    },
  );
}

/** Creates a new ATProto app password (the secret is returned once). */
export async function createPersonalAppPassword(
  rawName: string,
): Promise<{ ok: true; created: CreatedAppPassword } | ActionFailure> {
  const name = parseInput(text, rawName)?.trim();
  if (!name || name.length > MAX_APP_PW_NAME) {
    return { ok: false, message: "Enter a name between 1 and 100 characters." };
  }
  return runWithScope(
    { kind: "personal" },
    "createPersonalAppPassword",
    "We couldn't confirm whether the app password was created. Reload to check.",
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.createAppPassword",
        "Couldn't create the app password.",
        { method: "POST", body: { name } },
      );
      if (!answer.ok) return answer;
      const created = (await answer.response.json()) as CreatedAppPassword;
      return { ok: true, created };
    },
  );
}

/** Revokes an ATProto app password by name. */
export async function revokePersonalAppPassword(rawName: string): Promise<SimpleResult> {
  const name = parseInput(text, rawName)?.trim();
  if (!name || name.length > MAX_APP_PW_NAME) {
    return { ok: false, message: "Invalid app password name." };
  }
  return runWithScope(
    { kind: "personal" },
    "revokePersonalAppPassword",
    "We couldn't confirm whether the app password was revoked. Reload to check.",
    async (scope) => {
      const answer = await callElevated(
        scope,
        "com.atproto.server.revokeAppPassword",
        "Couldn't revoke the app password.",
        { method: "POST", body: { name } },
      );
      if (!answer.ok) return answer;
      return { ok: true };
    },
  );
}
