import type { l } from "@atproto/lex";
import * as badgeDefinition from "@hypercerts-org/lexicon/app/certified/badge/definition";
import * as activity from "@hypercerts-org/lexicon/org/hypercerts/claim/activity";
import * as collection from "@hypercerts-org/lexicon/org/hypercerts/collection";
import * as defs from "@hypercerts-org/lexicon/org/hypercerts/defs";
import { describe, expect, it, vi } from "vitest";
import {
  activityFieldLimits,
  checkField,
  imageLimits,
  isDateOrderValid,
  isHandleLike,
  isShare,
} from "./activity-rules";
import { badgeFieldLimits, checkBadgeField, iconLimits } from "./badge-rules";
import { countCharacters, getTitleProblem, hasMoreGraphemes } from "./form-rules";
import {
  bannerLimits,
  checkProjectField,
  getShortDescriptionProblem,
  projectFieldLimits,
} from "./project-rules";

type LexField = {
  type: string;
  options?: Record<string, unknown>;
  validator?: LexField;
  unwrap?: () => LexField;
};

function unwrap(schema: LexField): LexField {
  const inner = schema.type === "optional" ? schema.validator : schema.unwrap?.();
  return inner ? unwrap(inner) : schema;
}

/** The Lexicon's own limits on field `key`, as the generated ones are written. */
function lexiconLimit<T>(schema: l.Validator<T>, key: Extract<keyof T, string>) {
  const field = (schema as { shape?: Record<string, LexField> }).shape?.[key];
  if (!field) throw new Error(`Missing lexicon field ${key}`);
  const { maxLength, maxGraphemes, accept, maxSize } = unwrap(field).options ?? {};
  if (accept) return { accept, maxSize: maxSize ?? null };
  return {
    ...(field.type === "optional" && { optional: true }),
    ...(maxLength !== undefined && { maxLength }),
    ...(maxGraphemes !== undefined && { maxGraphemes }),
  };
}

describe("activity, project, and badge form rules", () => {
  it("counts characters as a reader does", () => {
    expect(countCharacters("café")).toBe(4);
    expect(countCharacters("👩‍🌾 farm")).toBe(6);
    expect(hasMoreGraphemes("👩‍🌾 farm", 6)).toBe(false);
    expect(hasMoreGraphemes("👩‍🌾 farm", 5)).toBe(true);
  });

  it("accepts a share above zero only", () => {
    expect(isShare("1")).toBe(true);
    expect(isShare("0.25")).toBe(true);
    expect(isShare("0")).toBe(false);
    expect(isShare("-1")).toBe(false);
    expect(isShare("1,5")).toBe(false);
  });

  it("tells a handle from a name", () => {
    expect(isHandleLike("alice.bsky.social")).toBe(true);
    expect(isHandleLike("@alice.bsky.social")).toBe(true);
    expect(isHandleLike("Village volunteers")).toBe(false);
    expect(isHandleLike("Dr. Smith")).toBe(false);
  });

  it("keeps the end on or after the start", () => {
    expect(isDateOrderValid("2026-01-01", "2026-01-01")).toBe(true);
    expect(isDateOrderValid("2026-02-01", "2026-01-01")).toBe(false);
    expect(isDateOrderValid("", "2026-01-01")).toBe(true);
  });

  // A form that allows more than its record does fails only on publishing.
  it("takes each field's limits from its own field in the Lexicon", () => {
    expect(activityFieldLimits).toEqual({
      title: lexiconLimit(activity.main.schema, "title"),
      shortDescription: lexiconLimit(activity.main.schema, "shortDescription"),
      description: lexiconLimit(defs.descriptionString.schema, "value"),
      workScope: lexiconLimit(activity.workScopeString.schema, "scope"),
      identity: lexiconLimit(activity.contributorIdentity.schema, "identity"),
      role: lexiconLimit(activity.contributorRole.schema, "role"),
      share: lexiconLimit(activity.contributor.schema, "contributionWeight"),
    });
    expect(projectFieldLimits).toEqual({
      title: lexiconLimit(collection.main.schema, "title"),
      shortDescription: lexiconLimit(collection.main.schema, "shortDescription"),
    });
    expect(badgeFieldLimits).toEqual({
      title: lexiconLimit(badgeDefinition.main.schema, "title"),
      badgeType: lexiconLimit(badgeDefinition.main.schema, "badgeType"),
      description: lexiconLimit(badgeDefinition.main.schema, "description"),
    });
    expect(imageLimits).toEqual(lexiconLimit(defs.smallImage.schema, "image"));
    expect(bannerLimits).toEqual(lexiconLimit(defs.largeImage.schema, "image"));
  });

  it("enforces field byte, grapheme, optional, and minimum-title rules", () => {
    expect(
      checkField.shortDescription({
        value: "a".repeat((activityFieldLimits.shortDescription.maxGraphemes ?? 0) + 1),
      }),
    ).toBe("Use at most 300 characters.");
    expect(checkField.title({ value: "a".repeat(activityFieldLimits.title.maxLength + 1) })).toBe(
      "This is too long.",
    );
    expect(checkField.share({ value: "" })).toBeUndefined();
    expect(checkField.title({ value: 42 })).toBe("This is required.");

    expect(
      checkProjectField.title({
        value: "a".repeat((projectFieldLimits.title.maxGraphemes ?? 0) + 1),
      }),
    ).toBe("Use at most 80 characters.");
    expect(getTitleProblem("  abc  ", checkProjectField.title)).toBe("Use at least 5 characters.");
    expect(getTitleProblem("Valid title", checkProjectField.title)).toBeUndefined();

    expect(getShortDescriptionProblem("   ", true)).toBe(
      "Add a short description for the project.",
    );
    expect(getShortDescriptionProblem("   ", false)).toBeUndefined();

    expect(checkBadgeField.title({ value: "a".repeat(badgeFieldLimits.title.maxLength + 1) })).toBe(
      "This is too long.",
    );
    expect(iconLimits.accept).not.toContain("image/svg+xml");
  });

  it("short-circuits inputs above maxLength without calling Intl.Segmenter", () => {
    const segmentSpy = vi.spyOn(Intl.Segmenter.prototype, "segment");
    const overTitle = "a".repeat(projectFieldLimits.title.maxLength + 1);
    const overShortDesc = "a".repeat(activityFieldLimits.shortDescription.maxLength + 1);

    expect(getTitleProblem(overTitle, checkProjectField.title)).toBe("This is too long.");
    expect(checkField.shortDescription({ value: overShortDesc })).toBe("This is too long.");
    expect(segmentSpy).not.toHaveBeenCalled();
  });
});
