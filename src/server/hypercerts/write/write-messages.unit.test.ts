import { describe, expect, it } from "vitest";
import { buildFailure, SIGN_IN_DOESNT_ALLOW } from "./write-messages";

describe("buildFailure", () => {
  const messages = { forbidden: "The group refused.", unavailable: "Try again." };

  it("answers with the reason and what the messages say about it", () => {
    expect(buildFailure("unavailable", messages)).toEqual({
      ok: false,
      reason: "unavailable",
      message: "Try again.",
    });
  });

  it("overrides forbidden with the personal sign-in message only when asOrganization is false", () => {
    expect(buildFailure("forbidden", messages, false)).toEqual({
      ok: false,
      reason: "forbidden",
      message: SIGN_IN_DOESNT_ALLOW,
    });
    expect(buildFailure("forbidden", messages, true)).toEqual({
      ok: false,
      reason: "forbidden",
      message: "The group refused.",
    });
    expect(buildFailure("forbidden", messages).message).toBe("The group refused.");
    expect(buildFailure("unavailable", messages, false).message).toBe("Try again.");
  });
});
