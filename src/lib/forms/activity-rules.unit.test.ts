import { describe, expect, it, vi } from "vitest";
import {
  activityFieldLimits,
  checkField,
  datesInOrder,
  imageLimits,
  isShare,
  looksLikeHandle,
} from "./activity-rules";
import { badgeFieldLimits, checkBadgeField, iconLimits } from "./badge-rules";
import {
  characters,
  fieldLabels,
  fieldProblems,
  hasMoreGraphemes,
  titleProblem,
} from "./form-rules";
import {
  bannerLimits,
  checkProjectField,
  projectFieldLimits,
  shortDescriptionProblem,
} from "./project-rules";

describe("activity, project, and badge form rules", () => {
  it("counts characters as a reader does", () => {
    expect(characters("café")).toBe(4);
    expect(characters("👩‍🌾 farm")).toBe(6);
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
    expect(titleProblem("  abc  ", checkProjectField.title)).toBe("Use at least 5 characters.");
    expect(titleProblem("Valid title", checkProjectField.title)).toBeUndefined();

    expect(shortDescriptionProblem("   ", 0)).toBe("Add a short description for the project.");
    expect(shortDescriptionProblem("   ", 2)).toBeUndefined();

    expect(checkBadgeField.title({ value: "a".repeat(badgeFieldLimits.title.maxLength + 1) })).toBe(
      "This is too long.",
    );
    expect(iconLimits.accept).not.toContain("image/svg+xml");
    expect(imageLimits.maxSize).toBeGreaterThan(0);
    expect(bannerLimits.maxSize).toBeGreaterThan(0);
  });

  it("short-circuits inputs above maxLength without calling Intl.Segmenter", () => {
    const segmentSpy = vi.spyOn(Intl.Segmenter.prototype, "segment");
    const overTitle = "a".repeat(projectFieldLimits.title.maxLength + 1);
    const overShortDesc = "a".repeat(activityFieldLimits.shortDescription.maxLength + 1);

    expect(titleProblem(overTitle, checkProjectField.title)).toBe("This is too long.");
    expect(checkField.shortDescription({ value: overShortDesc })).toBe("This is too long.");
    expect(segmentSpy).not.toHaveBeenCalled();
  });

  it("collects the first problem per field and labels list fields cleanly", () => {
    const problems = fieldProblems();
    problems.add("title", undefined);
    problems.add("title", "First error");
    problems.add("title", "Second error");
    expect(problems.fields).toEqual({ title: "First error" });

    const label = fieldLabels({ title: "Title" }, { prefix: "links[", label: "Links" });
    expect(label("title")).toBe("Title");
    expect(label("links[0].url")).toBe("Links");
    expect(label("other")).toBe("other");
  });
});
