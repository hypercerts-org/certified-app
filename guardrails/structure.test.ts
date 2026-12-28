// Where each kind of code lives (README, "Folder structure"). The folders
// split first by where the code runs, so a file's path says whether it can
// reach the browser. There is no baseline: the code already keeps to these.

import { matchesGlob } from "node:path";
import { describe, it } from "vitest";
import { expectNone, type Source, sourceFiles } from "./source";

/** The only files that sit directly in a folder whose code belongs in its subfolders. */
const LOOSE_FILES: Record<string, string[]> = {
  src: ["proxy.ts"],
  "src/components": [],
  "src/lib": ["apps.ts", "format.ts", "query-keys.ts", "safe-url.ts"],
  "src/server": ["valkey.ts"],
};

/** What a folder's files may not import at run time, and the files that may. */
const LAYERS: { folder: string; never: string[]; except?: string[]; advice: string }[] = [
  {
    folder: "src/lib",
    never: ["app", "actions", "components", "hooks", "server"],
    advice:
      "src/lib is plain code that runs on the server and in the browser. Server code belongs in src/server, React in src/components or src/hooks.",
  },
  {
    folder: "src/server",
    never: ["app", "actions", "components", "hooks"],
    // Share images are drawn from the site's own wordmark.
    except: ["src/server/seo/og/**"],
    advice: "src/server is what pages, route handlers and Server Actions call, not the reverse.",
  },
  {
    folder: "src/hooks",
    never: ["app", "components", "server"],
    advice: "Hooks run in the browser. Components use them, not the reverse.",
  },
  {
    folder: "src/components",
    never: ["app"],
    advice: "Routes in src/app use components, not the reverse.",
  },
  {
    folder: "src/actions",
    never: ["app", "components", "hooks"],
    advice: "Server Actions use src/server and src/lib only.",
  },
];

const inFolder = (source: Source, folder: string) => source.file.startsWith(`${folder}/`);

const hasDirective = (source: Source, directive: string) =>
  source.program.body.some((node) => "directive" in node && node.directive === directive);

describe("structure", { timeout: 30_000 }, () => {
  it("keeps files in the folder for their kind", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const folder = source.file.slice(0, source.file.lastIndexOf("/"));
      const name = source.file.slice(folder.length + 1);
      if (LOOSE_FILES[folder] && !LOOSE_FILES[folder].includes(name)) {
        problems.push(
          `${source.file} is loose in ${folder}. Put it in the subfolder for its purpose (README, "Folder structure").`,
        );
      }
    }
    expectNone("Loose files", problems);
  });

  it("opens every file with a comment that says what it is for", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const firstCode = source.program.body.find(
        (node) => !("directive" in node && node.directive),
      );
      const [header] = source.comments;
      const opens = header && header.start < (firstCode?.start ?? Number.POSITIVE_INFINITY);
      if (
        !opens ||
        !source.code.startsWith("//", header.start) ||
        /^ upstream:/.test(header.value)
      ) {
        problems.push(
          `${source.file} doesn't open with a \`//\` comment. Say in a line or two what the file is for, above its imports.`,
        );
      }
    }
    expectNone("Files without an opening comment", problems);
  });

  it("marks server code and Server Actions, and keeps them in their folders", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const { file } = source;
      const serverOnly = source.imports.some((entry) => entry.module === "server-only");
      if (inFolder(source, "src/server") && !serverOnly) {
        problems.push(`${file} needs \`import "server-only"\`, as everything in src/server does.`);
      }
      if ((inFolder(source, "src/lib") || inFolder(source, "src/hooks")) && serverOnly) {
        problems.push(`${file} is server-only: move it to src/server.`);
      }
      const isAction = hasDirective(source, "use server");
      if (isAction && !inFolder(source, "src/actions")) {
        problems.push(`${file} holds Server Actions: move them to src/actions.`);
      }
      if (inFolder(source, "src/actions") && !isAction && !file.endsWith("/types.ts")) {
        problems.push(`${file} isn't a "use server" file: move it to src/server or src/lib.`);
      }
    }
    expectNone("Code outside the folder for where it runs", problems);
  });

  it("imports only in the direction the folders allow", () => {
    const problems: string[] = [];
    for (const source of sourceFiles()) {
      const layer = LAYERS.find(({ folder }) => inFolder(source, folder));
      if (!layer || layer.except?.some((pattern) => matchesGlob(source.file, pattern))) continue;
      for (const entry of source.imports) {
        if (entry.typeOnly) continue;
        const target = /^@\/([^/]+)\//.exec(entry.module)?.[1];
        if (target && layer.never.includes(target)) {
          problems.push(`${source.file} imports ${entry.module}. ${layer.advice}`);
        }
      }
    }
    expectNone("Imports against the folder order", problems);
  });
});
