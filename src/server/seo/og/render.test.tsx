import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createOgFontLoader, familiesForLanguageCode, renderOgPng, renderOgSvg } from "./render";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

async function bundledFontBytes(): Promise<Uint8Array> {
  return new Uint8Array(
    await readFile(join(process.cwd(), "src/server/seo/og/fonts/InstrumentSans-Regular.ttf")),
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

  it("splits pipe-delimited Han codes to CJK families, keeps subsets distinct, isolates Satori font loaders, and renders kanji, kana, and simplified-only Han without .notdef boxes (#339)", async () => {
    expect(familiesForLanguageCode("ja-JP|zh-CN|zh-TW|zh-HK")).toEqual([
      "Noto Sans JP",
      "Noto Sans SC",
      "Noto Sans TC",
      "Noto Sans HK",
    ]);
    expect(familiesForLanguageCode("symbol")).toEqual(["Noto Sans Symbols", "Noto Sans Symbols 2"]);
    expect(familiesForLanguageCode("emoji")).toEqual([]);
    expect(familiesForLanguageCode("unrecognized-script")).toEqual([
      "Noto Sans",
      "Noto Sans Symbols",
      "Noto Sans Symbols 2",
    ]);
    expect(
      familiesForLanguageCode("ja-JP|ja-JP|ko-KR|th-TH|ar-AR|he-IL").length,
    ).toBeLessThanOrEqual(4);

    const [jpKanji, jpKana, scShu] = await Promise.all([
      readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-jp-kanji.ttf")),
      readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-jp-kana.ttf")),
      readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-sc-shu.ttf")),
    ]);

    const requestedFamilies: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const parsed = new URL(url);
      if (parsed.hostname === "fonts.googleapis.com") {
        const family = parsed.searchParams.get("family") ?? "";
        const text = parsed.searchParams.get("text") ?? "";
        requestedFamilies.push(family);
        if (family === "Noto Sans JP" && text.includes("の")) {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/jp-kana.ttf) format('truetype'); }",
            { status: 200 },
          );
        }
        if (family === "Noto Sans JP" && text.includes("東")) {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/jp-kanji.ttf) format('truetype'); }",
            { status: 200 },
          );
        }
        if (family === "Noto Sans SC" && text.includes("树")) {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/sc-shu.ttf) format('truetype'); }",
            { status: 200 },
          );
        }
        return new Response("", { status: 404 });
      }
      if (parsed.hostname === "fonts.gstatic.com") {
        if (parsed.pathname === "/s/jp-kana.ttf") {
          return new Response(new Uint8Array(jpKana), { status: 200 });
        }
        if (parsed.pathname === "/s/jp-kanji.ttf") {
          return new Response(new Uint8Array(jpKanji), { status: 200 });
        }
        if (parsed.pathname === "/s/sc-shu.ttf") {
          return new Response(new Uint8Array(scShu), { status: 200 });
        }
      }
      return new Response("", { status: 404 });
    };

    const loader = createOgFontLoader({ fetchImpl: fakeFetch });
    const element = (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          backgroundColor: "#ffffff",
          fontFamily: '"Instrument Sans"',
          fontSize: 40,
        }}
      >
        <div>のプロジェクト</div>
        <div>東京</div>
        <div>树</div>
      </div>
    );

    const svg = await renderOgSvg(element, { fontLoader: loader });
    expect(requestedFamilies).toContain("Noto Sans JP");
    expect(requestedFamilies).toContain("Noto Sans SC");
    expect(requestedFamilies).toContain("Noto Sans TC");
    expect(requestedFamilies).toContain("Noto Sans HK");
    expect(requestedFamilies).not.toContain("Noto Sans");

    // Each line must render real vector glyphs, not Noto .notdef tofu boxes (26 cmds/char).
    const paths = [...svg.matchAll(/<path[^>]*d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toHaveLength(3);
    const cmdCounts = paths.map((d) => (d.match(/[MLHVQCTSAZ]/gi) ?? []).length);
    // Kana (7 chars: 359 vs 182 .notdef), Kanji (2 chars: 144 vs 52 .notdef), 树 (126 vs 26 .notdef).
    expect(cmdCounts[0]).toBeGreaterThan(250);
    expect(cmdCounts[1]).toBeGreaterThan(80);
    expect(cmdCounts[2]).toBeGreaterThan(60);

    // Case-distinct subsets get distinct lowercased font names (no Greek/Cyrillic shadowing).
    const sampleFont = await bundledFontBytes();
    const caseLoader = createOgFontLoader({
      fetchImpl: async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(url).hostname === "fonts.googleapis.com") {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/case.ttf) format('truetype'); }",
            { status: 200 },
          );
        }
        return new Response(new Uint8Array(sampleFont), { status: 200 });
      },
    });
    const upper = await caseLoader.load("unknown", "Δ");
    const lower = await caseLoader.load("unknown", "δ");
    expect(Array.isArray(upper) && Array.isArray(lower)).toBe(true);
    if (Array.isArray(upper) && Array.isArray(lower)) {
      expect(upper[0]?.name.toLowerCase()).not.toBe(lower[0]?.name.toLowerCase());
    }

    // Tight LRU bounds during a 4-family Han load still return all loaded fonts safely.
    const tightLoader = createOgFontLoader({
      maxEntries: 2,
      maxBytes: sampleFont.byteLength * 2,
      fetchImpl: async (input) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(url).hostname === "fonts.googleapis.com") {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/han.ttf) format('truetype'); }",
            { status: 200 },
          );
        }
        return new Response(new Uint8Array(sampleFont), { status: 200 });
      },
    });
    const hanFonts = await tightLoader.load("ja-JP|zh-CN|zh-TW|zh-HK", "東");
    expect(Array.isArray(hanFonts) ? hanFonts : []).toHaveLength(4);
    expect(tightLoader.stats().entries).toBeLessThanOrEqual(2);
    expect(tightLoader.stats().bytes).toBeLessThanOrEqual(sampleFont.byteLength * 2);

    // Re-rendering hits our LRU cache for cached families; Satori does not leak fonts across loaders.
    const fetchesBeforeRepeat = requestedFamilies.filter(
      (f) => f === "Noto Sans JP" || f === "Noto Sans SC",
    ).length;
    const png = await renderOgPng(element, { fontLoader: loader });
    expect([...png.slice(0, 4)]).toEqual(PNG_MAGIC);
    expect(loader.stats().entries).toBe(3);
    expect(
      requestedFamilies.filter((f) => f === "Noto Sans JP" || f === "Noto Sans SC").length,
    ).toBe(fetchesBeforeRepeat);

    // A fresh empty loader must still be called (proving previous render's fonts weren't pinned in Satori).
    let freshCalls = 0;
    await renderOgSvg(element, {
      fontLoader: {
        load: async () => {
          freshCalls += 1;
          return [];
        },
        stats: () => ({ entries: 0, bytes: 0 }),
        clear: () => {},
      },
    });
    expect(freshCalls).toBeGreaterThan(0);
  });
});
