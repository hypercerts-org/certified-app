import { describe, expect, it } from "vitest";
import { failed, recordMessages, SIGN_IN_DOESNT_ALLOW } from "./write-messages";

const PUBLISH_REASONS = ["signed-out", "forbidden", "invalid", "unknown", "unavailable"] as const;
const MUTATE_REASONS = [...PUBLISH_REASONS, "conflict"] as const;

describe("recordMessages", () => {
  it.each(["activity", "project"] as const)(
    "produces distinct, non-empty messages across every failure reason for %s actions",
    (noun) => {
      const table = recordMessages(noun);
      expect(Object.keys(table.publish).sort()).toEqual([...PUBLISH_REASONS].sort());
      expect(Object.keys(table.edit).sort()).toEqual([...MUTATE_REASONS].sort());
      expect(Object.keys(table.delete).sort()).toEqual([...MUTATE_REASONS].sort());

      for (const group of [table.publish, table.edit, table.delete]) {
        const values = Object.values(group);
        for (const msg of values) {
          expect(msg.trim().length).toBeGreaterThan(0);
        }
        expect(new Set(values).size).toBe(values.length);
      }
    },
  );

  it("interpolates the record noun into publish, edit, and delete messages", () => {
    const activity = recordMessages("activity");
    const project = recordMessages("project");

    for (const key of ["invalid", "unknown", "unavailable"] as const) {
      expect(activity.publish[key]).toContain("activity");
      expect(project.publish[key]).toContain("project");
      expect(activity.publish[key]).not.toBe(project.publish[key]);
    }
    for (const key of ["conflict", "forbidden", "unknown"] as const) {
      expect(activity.edit[key]).toContain("activity");
      expect(project.edit[key]).toContain("project");
      expect(activity.edit[key]).not.toBe(project.edit[key]);
    }
    for (const key of MUTATE_REASONS) {
      expect(activity.delete[key]).toContain("activity");
      expect(project.delete[key]).toContain("project");
      expect(activity.delete[key]).not.toBe(project.delete[key]);
    }
  });
});

describe("failed", () => {
  const messages = { forbidden: "The group refused.", unavailable: "Try again." };

  it("answers with the reason and what the messages say about it", () => {
    expect(failed("unavailable", messages)).toEqual({
      ok: false,
      reason: "unavailable",
      message: "Try again.",
    });
  });

  it("overrides forbidden with the personal sign-in message only when asOrg is false", () => {
    expect(failed("forbidden", messages, false)).toEqual({
      ok: false,
      reason: "forbidden",
      message: SIGN_IN_DOESNT_ALLOW,
    });
    expect(failed("forbidden", messages, true)).toEqual({
      ok: false,
      reason: "forbidden",
      message: "The group refused.",
    });
    expect(failed("forbidden", messages).message).toBe("The group refused.");
    expect(failed("unavailable", messages, false).message).toBe("Try again.");
  });
});
