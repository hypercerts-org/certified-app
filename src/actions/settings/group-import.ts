"use server";

// Server Action for promoting the signed-in personal account into a CGS group
// (`app.certified.group.import`).

import { XrpcResponseError } from "@atproto/lex";
import { createOrganization } from "@hypercerts-org/sdk/organization";
import { updateTag } from "next/cache";
import { getOAuthSessionWithId, SessionUnavailableError } from "@/server/auth/dal";
import {
  callElevatedPds,
  type ElevatedScope,
  endElevatedSession,
  establishElevatedSession,
  readPdsError,
} from "@/server/auth/elevated-session";
import { unlockMessage } from "@/server/auth/scope";
import { CgsAuthError, importGroup } from "@/server/groups/cgs";
import { forgetMemberships } from "@/server/groups/cgs-members";
import { cgsErrorMessage, isUnknownCgsOutcome } from "@/server/groups/cgs-messages";
import { tags } from "@/server/hypercerts/cache";
import { parseInput, text } from "@/server/hypercerts/write/action-input";
import { sdkContext } from "@/server/hypercerts/write/sdk";
import {
  isPreviewLiveWriteBlocked,
  PREVIEW_WRITE_BLOCKED,
} from "@/server/hypercerts/write/write-access";
import { trackServerEvent } from "@/server/telemetry/analytics";
import { logError } from "@/server/telemetry/log";
import type { CreatedAppPassword, PromoteToGroupResult } from "./types";

// upstream: cgs-group-import
/**
 * Promotes the signed-in account into a CGS group.
 *
 * Uses the user's password once to open a temporary elevated session, mints a
 * dedicated app password for CGS (`Certified Group Service`), calls
 * `app.certified.group.import`, and tears down the elevated session. If the CGS
 * import is definitely refused (4xx or pre-call auth error), the minted app
 * password is revoked so nothing is left behind; on 5xx/timeouts or success it
 * stays active because CGS may have stored it to act on the group's behalf.
 */
export async function promotePersonalAccountToGroup(input: {
  password: string;
  authFactorToken?: string;
}): Promise<PromoteToGroupResult> {
  if (isPreviewLiveWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_BLOCKED };
  const password = parseInput(text, input?.password) ?? "";
  const authFactorToken = parseInput(text, input?.authFactorToken)?.trim();
  if (!password) return { ok: false, message: "Enter your account password." };

  try {
    const auth = await getOAuthSessionWithId();
    if (!auth) return { ok: false, message: "Your session has ended. Sign in again." };
    const { session, sessionId } = auth;

    const scope: ElevatedScope = { kind: "personal", callerDid: session.did, sessionId };
    const established = await establishElevatedSession(
      scope,
      password,
      authFactorToken || undefined,
    );
    if (established.status !== "ok") {
      return {
        ok: true,
        status: established.status,
        message: unlockMessage(established.status),
      };
    }

    const appPwName = `Certified Group Service (${Date.now().toString(36).slice(-4)})`;
    let mintedName: string | null = null;
    let imported: { groupDid: string; handle: string } | null = null;

    try {
      const createdRes = await callElevatedPds(scope, "com.atproto.server.createAppPassword", {
        method: "POST",
        body: { name: appPwName },
      });
      if (createdRes.kind === "locked" || !createdRes.response.ok) {
        const msg =
          createdRes.kind === "ok"
            ? await readPdsError(createdRes.response, "Couldn't prepare group credentials.")
            : "Your password session expired. Please try again.";
        return { ok: false, message: msg };
      }
      const created = (await createdRes.response.json()) as CreatedAppPassword;
      mintedName = created.name;

      imported = await importGroup(session, {
        appPassword: created.password,
        ownerDid: session.did,
      });
    } catch (err) {
      // Only revoke the minted app password when we know CGS did NOT commit
      // the import (4xx refusal or service-auth failure before CGS was called).
      // On 5xx/timeouts CGS may have stored the password already; revoking it
      // would brick the newly imported group.
      const definitelyNotCommitted =
        err instanceof CgsAuthError ||
        (err instanceof XrpcResponseError && err.status >= 400 && err.status < 500);
      if (mintedName && definitelyNotCommitted) {
        await callElevatedPds(scope, "com.atproto.server.revokeAppPassword", {
          method: "POST",
          body: { name: mintedName },
        }).catch((revokeErr) => logError("[settings] import rollback revoke failed", revokeErr));
      }
      // It may be a group now: reloading, as the message asks, must show it.
      if (isUnknownCgsOutcome(err)) {
        await forgetMemberships(session.did).catch((cacheErr) =>
          logError("[settings] failed to clear membership cache after import", cacheErr),
        );
        updateTag(tags.memberships(session.did));
      }
      return {
        ok: false,
        message: cgsErrorMessage(
          err,
          "Couldn't turn this account into a group right now. Please try again.",
          {
            GroupAlreadyRegistered: "This account is already registered as a group.",
            InvalidAppPassword: "The group service couldn't verify the account credentials.",
          },
          "We couldn't confirm whether the account became a group. Reload to check.",
        ),
      };
    } finally {
      // Close the elevated password session so it doesn't linger after import.
      await endElevatedSession(scope).catch(() => {});
    }

    // Seed the organization marker record if missing (best-effort; group is already imported).
    try {
      await createOrganization(
        await sdkContext(session),
        { organization: {} },
        { repo: session.did },
      );
    } catch (err) {
      logError("[settings] organization marker after import failed", err, { did: session.did });
    }

    await forgetMemberships(session.did).catch((err) =>
      logError("[settings] failed to clear membership cache after import", err),
    );
    updateTag(tags.memberships(session.did));
    updateTag(tags.actor(session.did));
    updateTag(tags.explore());

    await trackServerEvent("Create organization", { props: { via: "promote" } });
    return { ok: true, status: "ok", groupDid: imported.groupDid, handle: imported.handle };
  } catch (err) {
    if (!(err instanceof SessionUnavailableError)) {
      logError("[settings] promotePersonalAccountToGroup error", err);
    }
    return {
      ok: false,
      message: "Couldn't turn this account into a group right now. Please try again.",
    };
  }
}
