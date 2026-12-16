import { expect, it } from "vitest";
import { isDid } from "@/lib/validate";
import { isTestAccount, TEST_ACCOUNTS } from "./test-accounts";

it("lists only DIDs, the e2e tester among them", () => {
  for (const did of TEST_ACCOUNTS) expect(isDid(did), did).toBe(true);
  expect(isTestAccount("did:plc:mybak52h5b2aobvn6vvgvzep")).toBe(true);
  // A real organization that once posted a test record is not a test account.
  expect(isTestAccount("did:plc:pktwukejt6bnubpkhldnaeyc")).toBe(false);
});
