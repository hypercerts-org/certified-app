import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createSafeFetch, safeFetch, unpatchedFetch } = await import("./safe-fetch");

type NextPatchedFetch = typeof globalThis.fetch & {
  __nextPatched?: boolean;
  _nextOriginalFetch?: typeof globalThis.fetch;
};

describe("safe-fetch under Next.js patched fetch", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function installSimulatedNextFetch() {
    // Mirrors Next.js's patch-fetch.js: strips undici's `dispatcher` by
    // rebuilding Request without it, while exposing `_nextOriginalFetch`.
    const strippedSpy = vi.fn();
    const patched: NextPatchedFetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        strippedSpy(input, init);
        const { ...withoutDispatcher } = (init ?? {}) as Record<string, unknown>;
        delete withoutDispatcher.dispatcher;
        return realFetch(input, withoutDispatcher as RequestInit);
      },
      {
        __nextPatched: true,
        _nextOriginalFetch: realFetch,
      },
    );
    globalThis.fetch = patched;
    return strippedSpy;
  }

  it("bypasses Next's patched fetch so the SSRF dispatcher blocks loopback, private, and metadata IPs", async () => {
    const patchedSpy = installSimulatedNextFetch();

    for (const target of [
      "https://127.0.0.1/",
      "https://10.0.0.5/",
      "https://169.254.169.254/latest/meta-data/",
    ]) {
      await expect(safeFetch(target)).rejects.toThrow();
    }

    // Never fell through to the dispatcher-stripping wrapper.
    expect(patchedSpy).not.toHaveBeenCalled();
  });

  it("preserves the dispatcher argument when calling _nextOriginalFetch", async () => {
    const seenInits: (RequestInit | undefined)[] = [];
    const originalSpy = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenInits.push(init);
      return new Response("ok", { status: 200 });
    });
    globalThis.fetch = Object.assign(
      async () => {
        throw new Error("should not call patched wrapper");
      },
      { __nextPatched: true, _nextOriginalFetch: originalSpy as typeof fetch },
    );

    const custom = createSafeFetch({ allowImplicitRedirect: true });
    await custom("https://certified.app/test");

    expect(originalSpy).toHaveBeenCalledTimes(1);
    expect((seenInits[0] as { dispatcher?: unknown } | undefined)?.dispatcher).toBeDefined();
  });

  it("fails loud if Next.js patched fetch without exposing _nextOriginalFetch", () => {
    globalThis.fetch = Object.assign(async () => new Response("should never execute"), {
      __nextPatched: true,
    });

    expect(() => unpatchedFetch("https://example.com/")).toThrow(
      /refusing to bypass SSRF dispatcher/i,
    );
  });
});
