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
    allowed: ["src/lib/hypercerts/queries/**", "src/lib/hypercerts/views.ts"],
    advice:
      "Hypercerts API reads live in src/lib/hypercerts/queries/, mapped to view models in views.ts. Add or extend a query there and call it from here.",
  },
  {
    module: /^@hypercerts-org\/sdk(\/|$)/,
    allowed: ["src/lib/hypercerts/**", "src/lib/settings/**"],
    advice:
      "Repository writes go through the SDK in src/lib/hypercerts/sdk.ts, from the Server Actions in src/lib/hypercerts/*-actions.ts (or src/lib/settings/).",
  },
  {
    module: /^@hypercerts-org\/certified-group-service$/,
    allowed: ["src/lib/cgs.ts"],
    advice: "Certified Group Service calls live in src/lib/cgs.ts.",
  },
  {
    module: /^@atproto\/lex$/,
    names: ["Client"],
    allowed: [
      "src/lib/cgs.ts",
      "src/lib/hypercerts/queries/client.ts",
      "src/lib/hypercerts/sdk.ts",
      "src/lib/hypercerts/repo-reads.ts",
      "src/lib/settings/bluesky-sync-actions.ts",
    ],
    advice:
      "A new XRPC client is a new way to reach a PDS or service. Query the API through src/lib/hypercerts/queries/, read records with src/lib/hypercerts/repo-reads.ts, call CGS through src/lib/cgs.ts, and write with the SDK.",
  },
  {
    module: /^@vercel\/functions$/,
    allowed: ["src/lib/client-ip.ts"],
    advice: "Hosting-specific code lives in src/lib/client-ip.ts.",
  },
  {
    module: /^lucide-react$/,
    allowed: ["src/components/icons/**"],
    advice: "Icons come from @/components/icons (docs/icons.md).",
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
