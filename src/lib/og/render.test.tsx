import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createOgFontLoader, renderOgPng } from "./render";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

async function bundledFontBytes(): Promise<Uint8Array> {
  return new Uint8Array(
    await readFile(join(process.cwd(), "src/lib/og/fonts/InstrumentSans-Regular.ttf")),
  );
}

describe("renderOgPng and createOgFontLoader", () => {
  it("keeps dynamic font cache entries and memory bounded across many distinct non-Latin cards", async () => {
    const sampleFont = await bundledFontBytes();
    const seenUrls: string[] = [];
    let cssCalls = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      seenUrls.push(url);
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeInstanceOf(AbortSignal);

      const parsed = new URL(url);
      if (parsed.hostname === "fonts.googleapis.com") {
        cssCalls += 1;
        return new Response(
          `@font-face { src: url(https://fonts.gstatic.com/s/noto/v1/font-${cssCalls}.ttf) format('truetype'); }`,
          { status: 200, headers: { "Content-Type": "text/css" } },
        );
      }
      if (parsed.hostname === "fonts.gstatic.com") {
        return new Response(new Uint8Array(sampleFont), {
          status: 200,
          headers: {
            "Content-Type": "font/ttf",
            "Content-Length": String(sampleFont.byteLength),
          },
        });
      }
      throw new Error(`Unexpected host: ${parsed.hostname}`);
    };

    const maxEntries = 6;
    const maxBytes = sampleFont.byteLength * 4;
    const loader = createOgFontLoader({
      fetchImpl: fakeFetch,
      maxEntries,
      maxBytes,
      timeoutMs: 1_000,
    });

    const nonLatinTitles = [
      "東京の森林再生",
      "京都の河川保全",
      "大阪の湿地回復",
      "北海道の海洋保護",
      "서울 생태 복원",
      "부산 해양 보호",
      "القاهرة مشروع مياه",
      "بيروت غابة خضراء",
      "תל אביב שמירת טבע",
      "ירושלים יער חדש",
      "กรุงเทพ ป่าชายเลน",
      "เชียงใหม่ อนุรักษ์",
      "हिमालय वन संरक्षण",
      "गंगा जल शुद्धिकरण",
      "Verified ★ Impact",
      "Checked ✓ Project",
      "台北海岸保育",
      "香港紅樹林",
      "札幌自然再生",
      "福岡里山保全",
    ];

    for (const title of nonLatinTitles) {
      const png = await renderOgPng(
        <div
          style={{
            display: "flex",
            width: "100%",
            height: "100%",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#ffffff",
            fontFamily: '"Instrument Sans"',
            fontSize: 40,
          }}
        >
          {title}
        </div>,
        { fontLoader: loader },
      );
      expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
      expect(loader.stats().entries).toBeLessThanOrEqual(maxEntries);
      expect(loader.stats().bytes).toBeLessThanOrEqual(maxBytes);
    }

    expect(seenUrls.length).toBeGreaterThan(0);
    for (const url of seenUrls) {
      const host = new URL(url).hostname;
      expect(["fonts.googleapis.com", "fonts.gstatic.com"]).toContain(host);
    }
  }, 30_000);

  it("deduplicates equivalent character sets regardless of order, blocks emoji/untrusted hosts, and handles timeouts gracefully", async () => {
    const sampleFont = await bundledFontBytes();
    let fetchCount = 0;

    const fakeFetch: typeof fetch = async (input) => {
      fetchCount += 1;
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url).hostname === "fonts.googleapis.com") {
        return new Response(
          `@font-face { src: url(https://fonts.gstatic.com/s/noto/v1/cached.ttf) format('truetype'); }`,
          { status: 200 },
        );
      }
      return new Response(new Uint8Array(sampleFont), { status: 200 });
    };

    const loader = createOgFontLoader({ fetchImpl: fakeFetch, maxEntries: 8 });
    expect(await loader.load("emoji", "🌍")).toBe("");
    expect(fetchCount).toBe(0);

    await loader.load("ja-JP", "森木");
    const afterFirst = fetchCount;
    expect(afterFirst).toBe(2);
    // Reordered characters share the same normalized cache entry.
    await loader.load("ja-JP", "木森森");
    expect(fetchCount).toBe(afterFirst);

    // Untrusted font host inside CSS is rejected cleanly.
    const evilLoader = createOgFontLoader({
      fetchImpl: async () =>
        new Response(
          `@font-face { src: url(https://evil.example/steal.ttf) format('truetype'); }`,
          { status: 200 },
        ),
    });
    expect(await evilLoader.load("ja-JP", "森")).toEqual([]);
    expect(evilLoader.stats().entries).toBe(0);

    // Hanging upstream aborts via timeout without breaking PNG generation.
    const hangingLoader = createOgFontLoader({
      timeoutMs: 25,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        }),
    });
    const png = await renderOgPng(
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: "#ffffff",
          fontFamily: '"Instrument Sans"',
          fontSize: 40,
        }}
      >
        東京 ★ Timeout test
      </div>,
      { fontLoader: hangingLoader },
    );
    expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
    expect(hangingLoader.stats().entries).toBe(0);
  });

  it("enforces maxEntries LRU eviction, in-flight dedup, byte caps, URL strictness, and per-render load cap", async () => {
    const sampleFont = await bundledFontBytes();
    let cssCalls = 0;

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url).hostname === "fonts.googleapis.com") {
        cssCalls += 1;
        return new Response(
          `@font-face { src: url(https://fonts.gstatic.com/s/noto/v1/lru-${cssCalls}.ttf) format('truetype'); }`,
          { status: 200 },
        );
      }
      return new Response(new Uint8Array(sampleFont), { status: 200 });
    };

    // High byte limit so maxEntries: 2 is the binding constraint.
    const lruLoader = createOgFontLoader({
      fetchImpl: fakeFetch,
      maxEntries: 2,
      maxBytes: sampleFont.byteLength * 10,
    });
    // Concurrent in-flight calls for the same key share one fetch pair.
    await Promise.all([lruLoader.load("ja-JP", "森"), lruLoader.load("ja-JP", "森")]);
    expect(cssCalls).toBe(1);
    await lruLoader.load("ja-JP", "木");
    expect(cssCalls).toBe(2);
    // Touch "森" so "木" becomes least-recently-used.
    await lruLoader.load("ja-JP", "森");
    expect(cssCalls).toBe(2);
    // Adding "川" evicts "木", keeping "森" cached.
    await lruLoader.load("ja-JP", "川");
    expect(lruLoader.stats().entries).toBe(2);
    await lruLoader.load("ja-JP", "森");
    expect(cssCalls).toBe(3);

    // Rejects http:, custom ports, and suffix-spoofed hosts in Google CSS.
    for (const badUrl of [
      "http://fonts.gstatic.com/s/a.ttf",
      "https://fonts.gstatic.com:8443/s/a.ttf",
      "https://fonts.gstatic.com.evil.example/s/a.ttf",
      "https://user:pass@fonts.gstatic.com/s/a.ttf",
    ]) {
      const badLoader = createOgFontLoader({
        fetchImpl: async () =>
          new Response(`@font-face { src: url(${badUrl}) format('truetype'); }`, { status: 200 }),
      });
      expect(await badLoader.load("ja-JP", "森")).toEqual([]);
    }

    // Rejects oversized font both via Content-Length and streaming overflow (no Content-Length).
    const smallCapLoader = createOgFontLoader({
      maxSingleFontBytes: 16,
      fetchImpl: async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(url).hostname === "fonts.googleapis.com") {
          return new Response(
            `@font-face { src: url(https://fonts.gstatic.com/s/big.ttf) format('truetype'); }`,
            { status: 200 },
          );
        }
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(10));
            controller.enqueue(new Uint8Array(10));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      },
    });
    expect(await smallCapLoader.load("ja-JP", "森")).toEqual([]);
    expect(smallCapLoader.stats().entries).toBe(0);

    // Per-render load cap limits dynamic script fetches on one multi-script card.
    let dynamicCalls = 0;
    const countingLoader = {
      load: async () => {
        dynamicCalls += 1;
        return [];
      },
      stats: () => ({ entries: 0, bytes: 0 }),
      clear: () => {},
    };
    const png = await renderOgPng(
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: "#ffffff",
          fontFamily: '"Instrument Sans"',
          fontSize: 32,
        }}
      >
        東京 서울 القاهرة תל กรุงเทพ हिमालय ★
      </div>,
      { fontLoader: countingLoader, maxDynamicLoads: 2 },
    );
    expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
    expect(dynamicCalls).toBeLessThanOrEqual(2);
  });
});
