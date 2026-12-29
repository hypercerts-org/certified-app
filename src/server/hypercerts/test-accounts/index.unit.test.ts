import { describe, expect, it } from "vitest";
import { isDid } from "@/lib/records/validate";
import { isTestAccount, TEST_ACCOUNTS } from ".";

describe("TEST_ACCOUNTS", () => {
  it("lists only valid DIDs, including the e2e tester and excluding real orgs", () => {
    for (const did of TEST_ACCOUNTS) expect(isDid(did), did).toBe(true);
    expect(isTestAccount("did:plc:mybak52h5b2aobvn6vvgvzep")).toBe(true);
    // A real organization that once posted a test record is not a test account.
    expect(isTestAccount("did:plc:pktwukejt6bnubpkhldnaeyc")).toBe(false);
  });
});
