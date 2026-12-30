// Where each outside package may be imported. Each one is the edge to a
// service or library the app depends on, and keeping it in one place keeps
// the app's protocol code in one place. Type-only imports are allowed
// anywhere. There is no baseline: the code already keeps to these.

import { matchesGlob } from "node:path";
import { describe, it } from "vitest";
import { expectNone, sourceFiles } from "./source";

type Boundary = {
  /** The package, or a package and its subpaths. */
  module: RegExp;
  /** Only these names are restricted (all, when absent). */
  names?: string[];
  /** Where it may be imported. */
  allowed: string[];
  advice: string;
};

const BOUNDARIES: Boundary[] = [
  {
    module: /^@hypercerts-org\/api$/,
    allowed: ["src/server/hypercerts/queries/**", "src/server/hypercerts/views/**"],
    advice:
      "Hypercerts API reads live in src/server/hypercerts/queries/, mapped to view models in src/server/hypercerts/views/. Add or extend a query there and call it from here.",
  },
  {
    module: /^@hypercerts-org\/sdk(\/|$)/,
    allowed: ["src/server/hypercerts/**", "src/server/groups/**", "src/actions/**"],
    advice:
      "Repository writes go through the SDK in src/server/hypercerts/write/sdk.ts, from the Server Actions in src/actions/.",
  },
  {
    module: /^@hypercerts-org\/certified-group-service$/,
    allowed: ["src/server/groups/cgs.ts"],
    advice: "Certified Group Service calls live in src/server/groups/cgs.ts.",
  },
  {
    module: /^@atproto\/lex$/,
    names: ["Client"],
    allowed: [
      "src/server/groups/cgs.ts",
      "src/server/hypercerts/queries/client.ts",
      "src/server/hypercerts/write/sdk.ts",
      "src/server/hypercerts/write/repo-reads.ts",
      "src/actions/settings/bluesky-sync.ts",
    ],
    advice:
      "A new XRPC client is a new way to reach a PDS or service. Query the API through src/server/hypercerts/queries/, read records with src/server/hypercerts/write/repo-reads.ts, call CGS through src/server/groups/cgs.ts, and write with the SDK.",
  },
  {
    module: /^@vercel\/functions$/,
    allowed: ["src/server/http/client-ip.ts"],
    advice: "Hosting-specific code lives in src/server/http/client-ip.ts.",
  },
  {
    module: /^@hypercerts-org\/ui-react\/icons$/,
    names: ["*", "ICON_REGISTRY"],
    allowed: [],
    advice: "This bundles every icon. Import the ones you use by name.",
  },
  {
    module: /^lucide-react$/,
    allowed: [],
    advice: "Icons come from @hypercerts-org/ui-react/icons (docs/design-system.md).",
  },
];

describe("boundaries", { timeout: 30_000 }, () => {
  it("imports each outside package only where it belongs", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      for (const entry of source.imports) {
        if (entry.typeOnly) continue;
        for (const boundary of BOUNDARIES) {
          if (!boundary.module.test(entry.module)) continue;
          const restricted = boundary.names
            ? entry.names.filter((name) => boundary.names?.includes(name))
            : entry.names;
          if (restricted.length === 0 && boundary.names) continue;
          if (boundary.allowed.some((pattern) => matchesGlob(source.file, pattern))) continue;
          const what = boundary.names
            ? `${restricted.join(", ")} from ${entry.module}`
            : entry.module;
          problems.push(`${source.file} imports ${what}. ${boundary.advice}`);
        }
      }
    }
    expectNone("Imports outside their module", problems);
  });
});
