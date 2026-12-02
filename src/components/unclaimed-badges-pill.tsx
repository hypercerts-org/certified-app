import { unstable_rethrow } from "next/navigation";
import { getOwnMemberships, getUnclaimedBadgeCount } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Red notification pill showing what waits for the account's response:
 * unclaimed badge awards, and organizations that list it as a member (asked
 * about in Workspace → Badges and on its profile). Streamed inside its own
 * <Suspense fallback={null}> so Workspace nav links render immediately
 * without waiting on badge pagination.
 */
export async function UnclaimedBadgesPill({ did }: { did: string }) {
  let badges = 0;
  let memberships = 0;
  try {
    const [unclaimed, own] = await Promise.all([
      getUnclaimedBadgeCount(did),
      getOwnMemberships(did),
    ]);
    badges = unclaimed;
    memberships = own.pending.length;
  } catch (err) {
    unstable_rethrow(err);
    logError("[badges] unclaimed nav count failed", err, { did });
    return null;
  }
  const count = badges + memberships;
  if (count <= 0) return null;
  const waiting = [
    badges > 0 && counted(badges, "unclaimed badge", "unclaimed badges"),
    memberships > 0 && counted(memberships, "membership to answer", "memberships to answer"),
  ].filter(Boolean);
  return (
    <>
      <span className="nav-badge" aria-hidden>
        {count > 99 ? "99+" : count}
      </span>
      <span className="visually-hidden"> ({waiting.join(", ")})</span>
    </>
  );
}
