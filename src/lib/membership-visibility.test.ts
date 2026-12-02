import { describe, expect, it } from "vitest";
import { awardSyncNote, isMembershipVisibility } from "./membership-visibility";

describe("isMembershipVisibility", () => {
  it("accepts the three values CGS knows, and nothing else", () => {
    for (const value of ["public", "memberChoice", "none"]) {
      expect(isMembershipVisibility(value)).toBe(true);
    }
    for (const value of ["Public", "member_choice", "", null, undefined, 1, ["public"]]) {
      expect(isMembershipVisibility(value)).toBe(false);
    }
  });
});

describe("awardSyncNote", () => {
  // CGS returns once the records are queued: nothing may say they were added.
  it("says records are being added for the members who had none", () => {
    expect(awardSyncNote("public", { backfilled: 3, queued: 3 })).toBe(
      "Adding records for 3 members in the background. They can take a moment to appear.",
    );
    expect(awardSyncNote("memberChoice", { backfilled: 1, queued: 1 })).toMatch(
      /^Adding records for 1 member in/,
    );
  });

  it("counts queued updates apart from the members added", () => {
    expect(awardSyncNote("public", { backfilled: 2, queued: 5 })).toBe(
      "Adding records for 2 members and updating 3 records in the background. They can take a moment to appear.",
    );
    expect(awardSyncNote("public", { backfilled: 0, queued: 1 })).toBe(
      "Updating 1 record in the background.",
    );
  });

  it("says only what saving does when CGS doesn't say what it queued", () => {
    expect(awardSyncNote("memberChoice")).toBe(
      "Records for members who have none are being added in the background.",
    );
  });

  it("says when there was nothing to add", () => {
    expect(awardSyncNote("public", { backfilled: 0, queued: 0 })).toBe(
      "Every member already has a record.",
    );
  });

  it("says that records already published stay when the group publishes none", () => {
    expect(awardSyncNote("none")).toMatch(/no public record.*already published stay/);
  });

  it("never claims anything was added", () => {
    for (const awards of [
      { backfilled: 0, queued: 0 },
      { backfilled: 4, queued: 4 },
      { backfilled: 1, queued: 9 },
    ]) {
      expect(awardSyncNote("public", awards)).not.toMatch(/\badded\b/i);
    }
  });
});
