import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);

let createPatchedFetcher: (
  originFetch: typeof fetch,
  opts: { workAsyncStorage: unknown },
) => typeof fetch & { __nextPatched?: boolean; _nextOriginalFetch?: typeof fetch };
let createDedupeFetch: (originFetch: typeof fetch) => typeof fetch;
let workAsyncStorage: { run: <T>(store: Record<string, unknown>, fn: () => T) => T };

function errorChain(err: unknown): string {
  const parts: string[] = [];
  let cur: unknown = err;
  while (cur instanceof Error) {
    parts.push(cur.message);
    cur = cur.cause;
  }
  return parts.join(" | ");
}

const WORK_STORE = {
  route: "/test",
  page: "/test",
  isStaticGeneration: false,
  fetchCache: "default-no-store",
  isOnDemandRevalidate: false,
};

// Next.js's workAsyncStorage and trace span-store read AsyncLocalStorage off globalThis
// at require time (normally installed by Next's Node runtime bootstrap). Stub it only
// while loading Next's CJS modules and running each test so nothing leaks globally.
beforeAll(() => {
  const needsStub = !("AsyncLocalStorage" in globalThis);
  if (needsStub) {
    vi.stubGlobal("AsyncLocalStorage", AsyncLocalStorage);
  }
  try {
    ({ createPatchedFetcher } = require("next/dist/server/lib/patch-fetch") as {
      createPatchedFetcher: typeof createPatchedFetcher;
    });
    ({ createDedupeFetch } = require("next/dist/server/lib/dedupe-fetch") as {
      createDedupeFetch: typeof createDedupeFetch;
    });
    ({ workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external") as {
      workAsyncStorage: typeof workAsyncStorage;
    });
  } finally {
    if (needsStub) {
      vi.unstubAllGlobals();
    }
  }
});

describe("safe-fetch under Next.js patched fetch", () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    if (!("AsyncLocalStorage" in globalThis)) {
      vi.stubGlobal("AsyncLocalStorage", AsyncLocalStorage);
    }
  });

  afterEach(() => {
    vi.resetModules();
  });

  it("blocks loopback and private IPs on GET and POST even when Next.js patches fetch before import", async () => {
    // Mirror production order: Next patches globalThis.fetch BEFORE modules load.
    const deduped = createDedupeFetch(realFetch);
    vi.stubGlobal("fetch", createPatchedFetcher(deduped, { workAsyncStorage }));
    vi.resetModules();

    const { fetchPublicUrl } = await import("./safe-fetch");

    for (const [method, url] of [
      ["GET", "https://127.0.0.1/"],
      ["POST", "https://127.0.0.1/xrpc/com.atproto.server.createSession"],
      ["GET", "https://10.255.255.1/"],
      ["GET", "https://169.254.169.254/latest/meta-data/"],
    ] as const) {
      let caught: unknown;
      try {
        await workAsyncStorage.run(WORK_STORE, () =>
          fetchPublicUrl(url, method === "POST" ? { method: "POST", body: "{}" } : undefined),
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(errorChain(caught)).toMatch(/Blocked by url policy|non-unicast/i);
    }
  });

  it("delivers the unicast SSRF dispatcher so redirect hops to loopback/HTTP are blocked under Next.js patched fetch", async () => {
    type UndiciDispatcher = {
      dispatch: (
        opts: { origin: string; path: string; method: string },
        handler: { onError: (err: Error) => void },
      ) => boolean;
    };
    let capturedDispatcher: UndiciDispatcher | undefined;
    const captureFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedDispatcher = (init as { dispatcher?: UndiciDispatcher } | undefined)?.dispatcher;
      return new Response("ok", { status: 200 });
    });
    const deduped = createDedupeFetch(captureFetch as typeof fetch);
    vi.stubGlobal("fetch", createPatchedFetcher(deduped, { workAsyncStorage }));
    vi.resetModules();

    const { createSafeFetch } = await import("./safe-fetch");
    const safe = createSafeFetch({ allowImplicitRedirect: true });
    await workAsyncStorage.run(WORK_STORE, () => safe("https://certified.app/start"));

    // Next's patched fetch would strip `dispatcher`; fetchUnpatched preserves it.
    expect(capturedDispatcher).toBeDefined();

    // Simulate undici following a 302 redirect hop onto the preserved dispatcher.
    for (const hopOrigin of [
      "https://127.0.0.1",
      "https://169.254.169.254",
      "http://certified.app",
    ]) {
      let hopError: Error | undefined;
      try {
        capturedDispatcher?.dispatch(
          { origin: hopOrigin, path: "/internal", method: "GET" },
          {
            onError: (err) => {
              hopError = err;
            },
          },
        );
      } catch (err) {
        hopError = err as Error;
      }
      expect(hopError).toBeInstanceOf(Error);
      expect(errorChain(hopError)).toMatch(/Blocked by url policy/i);
    }
  });

  it("fails loud if Next.js patched fetch without exposing _nextOriginalFetch", async () => {
    vi.stubGlobal(
      "fetch",
      Object.assign(async () => new Response("should never execute"), {
        __nextPatched: true,
      }),
    );
    vi.resetModules();

    const { fetchUnpatched } = await import("./safe-fetch");
    expect(() => fetchUnpatched("https://certified.app/")).toThrow(
      /refusing to bypass SSRF dispatcher/i,
    );
  });
});
