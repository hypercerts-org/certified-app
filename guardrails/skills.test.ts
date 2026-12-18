// The agent skills describe the packages the app installs. The hypercerts-api
// skill is a copy from the API repository (it isn't in the npm package), so
// upgrading @hypercerts-org/api must refresh it.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./source";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("agent skills", { timeout: 30_000 }, () => {
  it("describe the installed @hypercerts-org/api", () => {
    const installed = (
      JSON.parse(read("node_modules/@hypercerts-org/api/package.json")) as { version: string }
    ).version;
    const described = read(".agents/skills/hypercerts-api/VERSION").trim();
    expect(
      described,
      `.agents/skills/hypercerts-api describes @hypercerts-org/api ${described}, but ${installed} is installed. ` +
        "Copy .agents/skills/hypercerts-api from the hypercerts-org/api repository at that release and update VERSION.",
    ).toBe(installed);
  });
});
