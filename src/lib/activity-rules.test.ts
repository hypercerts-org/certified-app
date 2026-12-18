import type { l } from "@atproto/lex";
import * as badgeDefinition from "@hypercerts-org/lexicon/app/certified/badge/definition";
import * as activity from "@hypercerts-org/lexicon/org/hypercerts/claim/activity";
import * as collection from "@hypercerts-org/lexicon/org/hypercerts/collection";
import * as defs from "@hypercerts-org/lexicon/org/hypercerts/defs";
import { describe, expect, it, vi } from "vitest";
import {
  activityFieldLimits,
  checkField,
  datesInOrder,
  imageLimits,
  isShare,
  looksLikeHandle,
} from "./activity-rules";
import { badgeFieldLimits } from "./badge-rules";
import { characters, type StringFieldLimit, titleProblem } from "./form-rules";
import { bannerLimits, checkProjectField, projectFieldLimits } from "./project-rules";

type LexField = {
  type: string;
  options?: Record<string, unknown>;
  validator?: LexField;
  unwrap?: () => LexField;
};

function fieldOf<T>(schema: l.Validator<T>, key: Extract<keyof T, string>): LexField {
  const field = (schema as { shape?: Record<string, LexField> }).shape?.[key];
  if (!field) throw new Error(`Missing lexicon field ${key}`);
  return field;
}

function unwrap(schema: LexField): LexField {
  const inner = schema.type === "optional" ? schema.validator : schema.unwrap?.();
  return inner ? unwrap(inner) : schema;
}

function readLexiconStringLimit(schema: LexField): StringFieldLimit {
  const optional = schema.type === "optional";
  const inner = unwrap(schema);
  const { maxLength, maxGraphemes } = inner.options ?? {};
  return {
    ...(optional ? { optional: true } : {}),
    ...(typeof maxLength === "number" ? { maxLength } : {}),
    ...(typeof maxGraphemes === "number" ? { maxGraphemes } : {}),
  };
}

function readLexiconBlobLimits(schema: LexField) {
  const { accept, maxSize } = unwrap(schema).options ?? {};
  return {
    accept: Array.isArray(accept) ? accept.filter((t): t is string => typeof t === "string") : [],
    maxSize: typeof maxSize === "number" ? maxSize : null,
  };
}

describe("activity rules", () => {
  it("counts characters as a reader does", () => {
    expect(characters("café")).toBe(4);
    expect(characters("👩‍🌾 farm")).toBe(6);
  });

  it("accepts a share above zero only", () => {
    expect(isShare("1")).toBe(true);
    expect(isShare("0.25")).toBe(true);
    expect(isShare("0")).toBe(false);
    expect(isShare("-1")).toBe(false);
    expect(isShare("1,5")).toBe(false);
  });

  it("tells a handle from a name", () => {
    expect(looksLikeHandle("alice.bsky.social")).toBe(true);
    expect(looksLikeHandle("@alice.bsky.social")).toBe(true);
    expect(looksLikeHandle("Village volunteers")).toBe(false);
    expect(looksLikeHandle("Dr. Smith")).toBe(false);
  });

  it("keeps the end on or after the start", () => {
    expect(datesInOrder("2026-01-01", "2026-01-01")).toBe(true);
    expect(datesInOrder("2026-02-01", "2026-01-01")).toBe(false);
    expect(datesInOrder("", "2026-01-01")).toBe(true);
  });

  it("matches @hypercerts-org/lexicon string and blob constraints exactly", () => {
    expect(activityFieldLimits).toEqual({
      title: readLexiconStringLimit(fieldOf(activity.main.schema, "title")),
      shortDescription: readLexiconStringLimit(fieldOf(activity.main.schema, "shortDescription")),
      description: readLexiconStringLimit(fieldOf(defs.descriptionString.schema, "value")),
      workScope: readLexiconStringLimit(fieldOf(activity.workScopeString.schema, "scope")),
      identity: readLexiconStringLimit(fieldOf(activity.contributorIdentity.schema, "identity")),
      role: readLexiconStringLimit(fieldOf(activity.contributorRole.schema, "role")),
      share: readLexiconStringLimit(fieldOf(activity.contributor.schema, "contributionWeight")),
    });
    expect(imageLimits).toEqual(readLexiconBlobLimits(fieldOf(defs.smallImage.schema, "image")));

    expect(projectFieldLimits).toEqual({
      title: readLexiconStringLimit(fieldOf(collection.main.schema, "title")),
      shortDescription: readLexiconStringLimit(fieldOf(collection.main.schema, "shortDescription")),
      description: readLexiconStringLimit(fieldOf(defs.descriptionString.schema, "value")),
    });
    expect(bannerLimits).toEqual(readLexiconBlobLimits(fieldOf(defs.largeImage.schema, "image")));

    expect({
      title: readLexiconStringLimit(fieldOf(badgeDefinition.main.schema, "title")),
      badgeType: readLexiconStringLimit(fieldOf(badgeDefinition.main.schema, "badgeType")),
      description: readLexiconStringLimit(fieldOf(badgeDefinition.main.schema, "description")),
    }).toEqual(badgeFieldLimits);

    expect(checkField.shortDescription({ value: "a".repeat(301) })).toBe(
      "Use at most 300 characters.",
    );
    expect(checkField.title({ value: "a".repeat(257) })).toBe("This is too long.");
    expect(checkField.share({ value: "" })).toBeUndefined();
    expect(checkProjectField.title({ value: "a".repeat(81) })).toBe("Use at most 80 characters.");
  });

  it("rejects multi-megabyte strings in O(1) without calling Intl.Segmenter", () => {
    const segmentSpy = vi.spyOn(Intl.Segmenter.prototype, "segment");
    const huge = "a".repeat(5_000_000);
    expect(titleProblem(huge, checkProjectField.title)).toBe("This is too long.");
    expect(checkField.shortDescription({ value: huge })).toBe("This is too long.");
    expect(segmentSpy).not.toHaveBeenCalled();
    segmentSpy.mockRestore();
  });
});
