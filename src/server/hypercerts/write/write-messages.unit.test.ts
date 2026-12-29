import { describe, expect, it } from "vitest";
import { failed, SIGN_IN_DOESNT_ALLOW } from "./write-messages";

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
