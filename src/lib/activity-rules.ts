// The new-activity form's checks, shared by the form and the action that
// publishes it, so both apply the same ones. The numeric limits mirror
// @hypercerts-org/lexicon (verified by activity-rules.test.ts) so the client
// form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/form-rules";

/** The lexicon's limits for each text field of the form (verified against @hypercerts-org/lexicon). */
export const activityFieldLimits = {
  title: { maxLength: 256 },
  shortDescription: { maxLength: 3000, maxGraphemes: 300 },
  description: { maxLength: 250000, maxGraphemes: 25000 },
  workScope: { maxLength: 10000, maxGraphemes: 1000 },
  identity: { maxLength: 1000, maxGraphemes: 100 },
  role: { maxLength: 1000, maxGraphemes: 100 },
  share: { optional: true, maxLength: 100 },
} as const satisfies Record<string, StringFieldLimit>;

type FieldName = keyof typeof activityFieldLimits;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkField = Object.fromEntries(
  Object.entries(activityFieldLimits).map(([name, limit]) => [name, stringFieldValidator(limit)]),
) as Record<FieldName, ReturnType<typeof stringFieldValidator>>;

/** The image's accepted types and largest size (`org.hypercerts.defs#smallImage`). */
export const imageLimits: { accept: string[]; maxSize: number | null } = {
  accept: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
  maxSize: 5_242_880,
};

/** A contributor's share: a positive decimal, such as 1 or 0.25 (the SDK's rule). */
export function isShare(text: string): boolean {
  return /^\d+(\.\d+)?$/.test(text) && Number(text) > 0;
}

/** An account given by its handle (alice.example.com, @alice.bsky.social). */
export function looksLikeHandle(text: string): boolean {
  return /^@?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/i.test(text.trim());
}

/** Dates as the form holds them (YYYY-MM-DD): the end may not come before the start. */
export function datesInOrder(start: string, end: string): boolean {
  return !start || !end || start <= end;
}
