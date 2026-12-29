// Exercise the base branch's standalone report against local GitHub responses.
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { ROOT } from "./source";

const filename = "src/actions/project.server.test.ts";

function report(files: { filename: string; patch?: string }[], reviewer?: string) {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    globalThis.fetch = async (path, init) => {
      if (path.includes("/compare/")) return Response.json({files: JSON.parse(process.env.FILES)});
      if (path.includes("/collaborators/")) return Response.json({ permission: path.includes("/reviewer/") ? "write" : "read" });
      if (path.includes("/comments")) {
        if (init.body) console.log(JSON.parse(init.body).body);
        return Response.json([]);
      }
      if (path.includes("/contents/guardrails/server-actions.json?ref=head") &&
          JSON.parse(process.env.FILES).some(f => f.filename === "guardrails/server-actions.json")) {
        return Response.json({unrateLimited: ["src/actions/project.ts#updateProject"]});
      }
      if (path.includes("/contents/")) return new Response(null, {status:404});
      throw new Error(path);
    };
    process.argv = ["node", "report.mjs", "--fail-on-weaken", "base", "head"];
    await import("./guardrails/report.mjs");
  `,
    ],
    {
      cwd: ROOT,
      env: {
        NODE_ENV: "test",
        FILES: JSON.stringify(files),
        PR_NUMBER: "1",
        GITHUB_REPOSITORY: "local/test",
        GITHUB_TOKEN: "fixture",
        EXCEPTION_REVIEWER: reviewer,
      },
      encoding: "utf8",
    },
  );
  if (result.error) throw result.error;
  return result;
}

it("reports fewer assertions as advice and ignores matcher rewrites", () => {
  const removed = "- expect(result).toBe(true)";
  const rewrite = report([{ filename, patch: `${removed}\n+ expect(result).toStrictEqual(true)` }]);
  expect(rewrite.status).toBe(0);
  expect(rewrite.stdout).not.toContain("Assertion counts");
  const loss = report([{ filename, patch: removed }]);
  expect(loss.status).toBe(0);
  expect(loss.stdout).toContain("Assertion counts (advisory)");
  expect(loss.stdout).toContain("1 fewer calls");
});

it("requires review for a new skipped test even if assertion counts are unchanged", () => {
  const fixture = report([
    { filename, patch: `+ const text = "it.skip('checks access', checkAccess)";` },
  ]);
  expect(fixture.status).toBe(0);
  const result = report([{ filename, patch: "+ it.skip('checks access', checkAccess)" }]);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("it.skip");
});

it("requires review for missing patches and capped comparisons", () => {
  for (const files of [[{ filename }], Array(300).fill({ filename, patch: "+ let x" })]) {
    const result = report(files);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Not checked");
    expect(result.stdout).not.toContain("No guardrail exception required");
  }
});

it("reports a new rate-limit exemption even when there is no TypeScript diff", () => {
  const result = report([{ filename: "guardrails/server-actions.json" }]);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("unrate-limited src/actions/project.ts#updateProject");
});

it("requires a fresh reviewer with write access for changes to rules", () => {
  const files = [{ filename: "guardrails/security.test.ts", patch: "+ const x = true" }];
  const approved = report(files, "reviewer");
  expect(approved.status).toBe(0);
  expect(approved.stdout).toContain("@reviewer");
  expect(report(files, "reader").status).toBe(1);
  expect(report(files).status).toBe(1);
});
