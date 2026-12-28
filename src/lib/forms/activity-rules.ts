// The activity form's checks, shared by the form and the action that
// saves it, so both apply the same ones. The limits come from
// @hypercerts-org/lexicon through the generated lexicon-limits.ts, so the
// client form doesn't bundle @atproto/lex.

import { type StringFieldLimit, stringFieldValidator } from "@/lib/forms/form-rules";
import { lexiconLimits } from "@/lib/generated/lexicon-limits";

const activity = "org.hypercerts.claim.activity";

/** The lexicon's limits for each text field of the form. */
export const activityFieldLimits = {
  title: lexiconLimits[activity].title,
  shortDescription: lexiconLimits[activity].shortDescription,
  description: lexiconLimits["org.hypercerts.defs#descriptionString"].value,
  workScope: lexiconLimits[`${activity}#workScopeString`].scope,
  identity: lexiconLimits[`${activity}#contributorIdentity`].identity,
  role: lexiconLimits[`${activity}#contributorRole`].role,
  share: lexiconLimits[`${activity}#contributor`].contributionWeight,
} as const satisfies Record<string, StringFieldLimit>;

type FieldName = keyof typeof activityFieldLimits;

/** Each text field's check against its lexicon limits: undefined, or what is wrong. */
export const checkField = Object.fromEntries(
  Object.entries(activityFieldLimits).map(([name, limit]) => [name, stringFieldValidator(limit)]),
) as Record<FieldName, ReturnType<typeof stringFieldValidator>>;

/** The image's accepted types and largest size (`org.hypercerts.defs#smallImage`). */
export const imageLimits: { accept: string[]; maxSize: number | null } = {
  accept: [...lexiconLimits["org.hypercerts.defs#smallImage"].image.accept],
  maxSize: lexiconLimits["org.hypercerts.defs#smallImage"].image.maxSize,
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
