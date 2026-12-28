// Diagnostic test runner: reports pyramid timing breakdown, flags slow files,
// and optionally replays the suite across year-end, leap-day, and DST dates
// and timezones to catch hidden clock/timezone assumptions.
//
// Usage:
//   pnpm test:diag              # single run + pyramid breakdown & slow warnings
//   pnpm test:diag --dates      # also replay across NYE / Leap Day / DST profiles
//   pnpm test:diag <pattern>    # run diagnostics for matching test file(s)

import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const checkDates = args.includes("--dates");
const filterArgs = args.filter((arg) => arg !== "--dates");

const THRESHOLDS_MS = {
  unit: 100,
  component: 300,
  server: 400,
  guardrails: 3000,
};

const DATE_PROFILES = [
  {
    name: "New Year's Eve (America/Los_Angeles)",
    tz: "America/Los_Angeles",
    iso: "2026-12-31T23:59:59.000Z",
  },
  { name: "Leap Day (UTC)", tz: "UTC", iso: "2028-02-29T12:00:00.000Z" },
  {
    name: "DST Spring Forward (Europe/Stockholm)",
    tz: "Europe/Stockholm",
    iso: "2026-03-29T00:59:59.000Z",
  },
];

function classifyTier(relPath) {
  if (relPath.startsWith("guardrails/")) return "guardrails";
  if (relPath.endsWith(".unit.test.ts")) return "unit";
  if (relPath.endsWith(".component.test.tsx")) return "component";
  if (relPath.endsWith(".server.test.ts") || relPath.endsWith(".server.test.tsx")) return "server";
  return "legacy";
}

function runVitest(envOverrides = {}) {
  const reportFile = join(tmpdir(), `certified-diag-${process.pid}-${Date.now()}.json`);
  const started = Date.now();
  const run = spawnSync(
    join(process.cwd(), "node_modules/.bin/vitest"),
    ["run", "--reporter=json", `--outputFile=${reportFile}`, ...filterArgs],
    {
      cwd: process.cwd(),
      env: { ...process.env, ...envOverrides },
      encoding: "utf8",
    },
  );
  const wallMs = Date.now() - started;
  let report = null;
  try {
    report = JSON.parse(readFileSync(reportFile, "utf8"));
  } finally {
    rmSync(reportFile, { force: true });
  }
  return { status: run.status ?? 1, stderr: run.stderr, stdout: run.stdout, wallMs, report };
}

const primary = runVitest();
if (!primary.report) {
  console.error(primary.stderr || primary.stdout || "Vitest produced no JSON report.");
  process.exit(primary.status || 1);
}

const rootPrefix = `${process.cwd()}/`;
const files = primary.report.testResults.map((result) => {
  const rel = result.name.startsWith(rootPrefix)
    ? result.name.slice(rootPrefix.length)
    : result.name;
  const dur = Math.round(result.endTime - result.startTime);
  const tests = result.assertionResults.length;
  const skipped = result.assertionResults.filter(
    (a) => a.status === "pending" || a.status === "skipped",
  ).length;
  const failed = result.assertionResults.filter((a) => a.status === "failed").length;
  const tier = classifyTier(rel);
  return { rel, tier, dur, tests, skipped, failed };
});

const tiers = {};
for (const file of files) {
  tiers[file.tier] ??= { files: 0, tests: 0, skipped: 0, failed: 0, sumMs: 0 };
  tiers[file.tier].files++;
  tiers[file.tier].tests += file.tests;
  tiers[file.tier].skipped += file.skipped;
  tiers[file.tier].failed += file.failed;
  tiers[file.tier].sumMs += file.dur;
}

console.log(`\n=== Test Diagnostics (wall: ${(primary.wallMs / 1000).toFixed(2)}s) ===`);
console.table(
  Object.entries(tiers).map(([tier, data]) => ({
    tier,
    files: data.files,
    tests: data.tests,
    skipped: data.skipped,
    failed: data.failed,
    sumMs: data.sumMs,
    avgMsPerTest: data.tests ? Number((data.sumMs / data.tests).toFixed(1)) : 0,
  })),
);

const slow = files
  .filter((file) => file.dur > (THRESHOLDS_MS[file.tier] ?? 400))
  .sort((a, b) => b.dur - a.dur);

if (slow.length > 0) {
  console.log("Slow file warnings:");
  for (const file of slow) {
    console.log(
      `  [SLOW ${file.tier}] ${file.rel}: ${file.dur}ms (budget ${THRESHOLDS_MS[file.tier]}ms)`,
    );
  }
} else {
  console.log("All test files are within their tier speed budgets.");
}

if (primary.status !== 0) {
  for (const result of primary.report.testResults) {
    for (const assertion of result.assertionResults) {
      if (assertion.status === "failed") {
        const rel = result.name.startsWith(rootPrefix)
          ? result.name.slice(rootPrefix.length)
          : result.name;
        console.error(`\nFAIL ${rel} > ${assertion.fullName}`);
        for (const msg of assertion.failureMessages ?? []) console.error(msg);
      }
    }
  }
  console.error("\nPrimary run failed.");
  process.exit(primary.status);
}

if (checkDates) {
  console.log("\n=== Determinism Check (Dates & Timezones) ===");
  for (const profile of DATE_PROFILES) {
    const res = runVitest({ TZ: profile.tz, TEST_CLOCK_ISO: profile.iso });
    const icon = res.status === 0 ? "PASS" : "FAIL";
    console.log(`  [${icon}] ${profile.name} (${(res.wallMs / 1000).toFixed(2)}s)`);
    if (res.status !== 0) {
      console.error(res.stderr || res.stdout);
      process.exit(res.status);
    }
  }
}
