import * as activity from "@hypercerts-org/lexicon/org/hypercerts/claim/activity";
import * as collection from "@hypercerts-org/lexicon/org/hypercerts/collection";
import * as defs from "@hypercerts-org/lexicon/org/hypercerts/defs";
import { describe, expect, it } from "vitest";
import {
  activityFieldLimits,
  checkField,
  datesInOrder,
  imageLimits,
  isShare,
  looksLikeHandle,
} from "./activity-rules";
import { characters, type StringFieldLimit } from "./form-rules";
import { blobLimits, fieldOf, type LexSchema } from "./lexicon-fields";
import { bannerLimits, checkProjectField, projectFieldLimits } from "./project-rules";

function readLexiconStringLimit(schema: LexSchema): StringFieldLimit {
  const optional = schema.type === "optional";
  const inner = optional && schema.validator ? schema.validator : schema;
  const { maxLength, maxGraphemes } = inner.options ?? {};
  return {
    ...(optional ? { optional: true } : {}),
    ...(typeof maxLength === "number" ? { maxLength } : {}),
    ...(typeof maxGraphemes === "number" ? { maxGraphemes } : {}),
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
    expect(imageLimits).toEqual(blobLimits(fieldOf(defs.smallImage.schema, "image")));

    expect(projectFieldLimits).toEqual({
      title: readLexiconStringLimit(fieldOf(collection.main.schema, "title")),
      shortDescription: readLexiconStringLimit(fieldOf(collection.main.schema, "shortDescription")),
      description: readLexiconStringLimit(fieldOf(defs.descriptionString.schema, "value")),
    });
    expect(bannerLimits).toEqual(blobLimits(fieldOf(defs.largeImage.schema, "image")));

    expect(checkField.shortDescription({ value: "a".repeat(301) })).toBe(
      "Use at most 300 characters.",
    );
    expect(checkField.title({ value: "a".repeat(257) })).toBe("This is too long.");
    expect(checkField.share({ value: "" })).toBeUndefined();
    expect(checkProjectField.title({ value: "a".repeat(81) })).toBe("Use at most 80 characters.");
  });
});
