// A group's "Public membership" setting (`membershipVisibility` on the
// Certified Group Service), and what saving it set in motion. Pure, so the
// settings row (a client component) and the Server Action share it.
//
// The setting is the group's intent. CGS writes the same public records
// (membership badge awards in the group's account) for "public" and
// "memberChoice", and none for new members under "none"; whatever the value,
// a membership shows on someone's profile only once they accept it
// (src/lib/hypercerts/membership-awards.ts).

export const MEMBERSHIP_VISIBILITIES = ["public", "memberChoice", "none"] as const;

export type MembershipVisibility = (typeof MEMBERSHIP_VISIBILITIES)[number];

export const isMembershipVisibility = (value: unknown): value is MembershipVisibility =>
  MEMBERSHIP_VISIBILITIES.includes(value as MembershipVisibility);

/** What CGS queued when the setting was saved (absent for "none"). */
export type AwardSync = { backfilled: number; queued: number };

const records = (n: number) => (n === 1 ? "1 record" : `${n} records`);
const members = (n: number) => (n === 1 ? "1 member" : `${n} members`);

/**
 * What saving the setting set in motion, in words. CGS returns once the
 * records are queued, not written, so this says they are being added.
 */
export function awardSyncNote(visibility: MembershipVisibility, awards?: AwardSync): string {
  if (visibility === "none") {
    return "New members get no public record. Records already published stay, and still end when someone leaves.";
  }
  // CGS always says what it queued for these two; without that, say only what saving does.
  if (!awards) return "Records for members who have none are being added in the background.";
  const updated = Math.max(0, awards.queued - awards.backfilled);
  if (awards.backfilled > 0) {
    return updated > 0
      ? `Adding records for ${members(awards.backfilled)} and updating ${records(updated)} in the background. They can take a moment to appear.`
      : `Adding records for ${members(awards.backfilled)} in the background. They can take a moment to appear.`;
  }
  if (updated > 0) return `Updating ${records(updated)} in the background.`;
  return "Every member already has a record.";
}
