import { describe, expect, it } from "vitest";
import { failed, invalidInput, recordMessages, SIGN_IN_DOESNT_ALLOW } from "./write-messages";

// The messages as each action spelled them out before they were built from
// one table: the activity's and the project's differ only by the noun.
const SPELLED_OUT = {
  activity: {
    publish: {
      "signed-out": "Your session has ended. Sign in again to publish.",
      forbidden: "You can't publish for this account. Check that you're still a member.",
      invalid: "The activity couldn't be published as entered.",
      unknown:
        "We couldn't confirm whether the activity was published. Check your workspace before trying again.",
      unavailable:
        "The activity couldn't be published right now. Your draft is still here; please try again.",
    },
    edit: {
      "signed-out": "Your session has ended. Sign in again to save changes.",
      conflict: "This activity was changed somewhere else. Reload to see the latest version.",
      forbidden: "Only the account itself and a group's admins and owners can edit this activity.",
      invalid: "The changes couldn't be saved as entered.",
      unknown:
        "We couldn't confirm whether your changes were saved. Reload the activity before trying again.",
      unavailable: "Couldn't save right now. Your changes are still here; please try again.",
    },
    delete: {
      "signed-out": "Your session has ended. Sign in again to delete this activity.",
      conflict: "This activity changed while deleting. Reload and try again.",
      forbidden:
        "Only the account itself and a group's admins and owners can delete this activity.",
      invalid: "This activity couldn't be deleted.",
      unknown: "We couldn't confirm whether the activity was deleted. Reload to check.",
      unavailable: "Couldn't delete the activity right now. Please try again.",
    },
  },
  project: {
    publish: {
      "signed-out": "Your session has ended. Sign in again to publish.",
      forbidden: "You can't publish for this account. Check that you're still a member.",
      invalid: "The project couldn't be published as entered.",
      unknown:
        "We couldn't confirm whether the project was published. Check your workspace before trying again.",
      unavailable:
        "The project couldn't be published right now. Your draft is still here; please try again.",
    },
    edit: {
      "signed-out": "Your session has ended. Sign in again to save changes.",
      conflict: "This project was changed somewhere else. Reload to see the latest version.",
      forbidden: "Only the account itself and a group's admins and owners can edit this project.",
      invalid: "The changes couldn't be saved as entered.",
      unknown:
        "We couldn't confirm whether your changes were saved. Reload the project before trying again.",
      unavailable: "Couldn't save right now. Your changes are still here; please try again.",
    },
    delete: {
      "signed-out": "Your session has ended. Sign in again to delete this project.",
      conflict: "This project changed while deleting. Reload and try again.",
      forbidden: "Only the account itself and a group's admins and owners can delete this project.",
      invalid: "This project couldn't be deleted.",
      unknown: "We couldn't confirm whether the project was deleted. Reload to check.",
      unavailable: "Couldn't delete the project right now. Please try again.",
    },
  },
};

describe("recordMessages", () => {
  it.each(["activity", "project"] as const)("says exactly what the %s actions said", (noun) => {
    expect(recordMessages(noun)).toEqual(SPELLED_OUT[noun]);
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

  it("blames the sign-in only when a personal account is refused", () => {
    expect(failed("forbidden", messages, false).message).toBe(SIGN_IN_DOESNT_ALLOW);
    expect(failed("forbidden", messages, true).message).toBe("The group refused.");
    expect(failed("forbidden", messages).message).toBe("The group refused.");
    expect(failed("unavailable", messages, false).message).toBe("Try again.");
  });
});

describe("invalidInput", () => {
  it("says what to fix", () => {
    expect(invalidInput("Add a title.")).toEqual({
      ok: false,
      reason: "invalid",
      message: "Add a title.",
    });
  });
});
