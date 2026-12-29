import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const sharedResolve = {
  // The "@/..." and "@test/..." paths from tsconfig.json, natively in Vite 8.
  tsconfigPaths: true,
  // Tests run server modules outside React Server Components, where the
  // "server-only" marker would throw.
  alias: {
    "server-only": fileURLToPath(new URL("node_modules/server-only/empty.js", import.meta.url)),
  },
};

export default defineConfig({
  resolve: sharedResolve,
  test: {
    projects: [
      {
        resolve: sharedResolve,
        test: {
          name: "unit",
          include: ["src/**/*.unit.test.ts"],
          environment: "node",
          isolate: false,
          restoreMocks: true,
          unstubGlobals: true,
          unstubEnvs: true,
          setupFiles: ["test/setup-unit.ts"],
        },
      },
      {
        resolve: sharedResolve,
        test: {
          name: "component",
          include: ["src/**/*.component.test.tsx"],
          environment: "happy-dom",
          pool: "vmThreads",
          isolate: true,
          restoreMocks: true,
          unstubGlobals: true,
          unstubEnvs: true,
          setupFiles: ["test/setup-component.ts"],
        },
      },
      {
        resolve: sharedResolve,
        test: {
          name: "server",
          include: ["src/**/*.server.test.{ts,tsx}"],
          environment: "node",
          pool: "threads",
          isolate: true,
          restoreMocks: true,
          unstubGlobals: true,
          unstubEnvs: true,
          setupFiles: ["test/setup-server.ts"],
        },
      },
      {
        resolve: sharedResolve,
        test: {
          name: "guardrails",
          include: ["guardrails/**/*.test.ts"],
          environment: "node",
          isolate: false,
        },
      },
    ],
  },
});
