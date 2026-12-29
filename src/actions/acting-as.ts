"use server";

// Server Action that switches which identity the user acts as: their own
// account or an organization.

import type { Did } from "@/lib/records/identifiers";
import { getActingAs } from "@/server/auth/acting-as";
import { getUser, SessionUnavailableError } from "@/server/auth/dal";
import { setActingAs } from "@/server/auth/session";
import { getMemberships } from "@/server/groups/memberships";
import { parseInput, did as validDid } from "@/server/hypercerts/write/action-input";
import { logError } from "@/server/telemetry/log";

/** `previous`: whom the user acted as before, for Undo. */
export type SwitchResult = { ok: true; previous: Did } | { ok: false };

/**
 * Acts as `did` from now on: the user's own account, or an organization they
 * belong to. Checked against the memberships for display (memberships.ts),
 * like the menu that offered it, so a switch needs no OAuth restore: acting
 * as only decides what pages show, and writes check CGS anyway. Called as a
 * Server Action, it returns the page re-rendered as the new identity in the
 * same round trip.
 */
export async function switchActingAs(account: Did): Promise<SwitchResult> {
  const did = parseInput(validDid, account);
  if (!did) return { ok: false };
  try {
    const user = await getUser();
    if (!user) return { ok: false };
    const previous = (await getActingAs()) ?? user.did;
    if (did === user.did) {
      await setActingAs(null);
    } else {
      const memberships = await getMemberships();
      if (!Array.isArray(memberships) || !memberships.some((m) => m.groupDid === did)) {
        return { ok: false };
      }
      await setActingAs(did);
    }
    // The changed cookie re-renders the page as the new identity.
    return { ok: true, previous };
  } catch (err) {
    if (!(err instanceof SessionUnavailableError)) logError("[acting-as] switch failed", err);
    return { ok: false };
  }
}
