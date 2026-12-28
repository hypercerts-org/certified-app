import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { useFixedClock } from "@test/clock";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createOgFontLoader, familiesForLanguageCode, renderOgPng, renderOgSvg } from "./render";
import { OG_SIZE } from "./text";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let sampleFont: Uint8Array;
let jpKanji: Uint8Array;
let jpKana: Uint8Array;
let scShu: Uint8Array;

beforeAll(async () => {
  const [bundled, kanji, kana, shu] = await Promise.all([
    readFile(join(process.cwd(), "src/server/seo/og/fonts/InstrumentSans-Regular.ttf")),
    readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-jp-kanji.ttf")),
    readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-jp-kana.ttf")),
    readFile(join(process.cwd(), "src/server/seo/og/__fixtures__/noto-sc-shu.ttf")),
  ]);
  sampleFont = new Uint8Array(bundled);
  jpKanji = new Uint8Array(kanji);
  jpKana = new Uint8Array(kana);
  scShu = new Uint8Array(shu);
});

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function googleFontsFetch(fontBytes: Uint8Array = sampleFont): {
  fetchImpl: typeof fetch;
  seenUrls: string[];
  getCssCalls: () => number;
  getFontCalls: () => number;
} {
  const seenUrls: string[] = [];
  let cssCalls = 0;
  let fontCalls = 0;

  const fetchImpl: typeof fetch = async (input) => {
    const url = requestUrl(input);
    seenUrls.push(url);
    const parsed = new URL(url);
    if (parsed.hostname === "fonts.googleapis.com") {
      cssCalls += 1;
      return new Response(
        `@font-face { src: url(https://fonts.gstatic.com/s/noto/v1/font-${cssCalls}.ttf) format('truetype'); }`,
        { status: 200, headers: { "Content-Type": "text/css" } },
      );
    }
    if (parsed.hostname === "fonts.gstatic.com") {
      fontCalls += 1;
      return new Response(new Uint8Array(fontBytes), {
        status: 200,
        headers: {
          "Content-Type": "font/ttf",
          "Content-Length": String(fontBytes.byteLength),
        },
      });
    }
    throw new Error(`Unexpected host: ${parsed.hostname}`);
  };

  return {
    fetchImpl,
    seenUrls,
    getCssCalls: () => cssCalls,
    getFontCalls: () => fontCalls,
  };
}

function card(text: string) {
  return (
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
      {text}
    </div>
  );
}

describe("familiesForLanguageCode", () => {
  it("splits pipe-delimited Han codes into CJK families and maps symbol, emoji, and unknown codes", () => {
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
  });
});

describe("renderOgPng and renderOgSvg", () => {
  it("renders a representative card end-to-end to a 1200x630 PNG", async () => {
    const png = await renderOgPng(card("Certified Impact"));

    expect([...png.slice(0, 8)]).toEqual(PNG_MAGIC);
    const ihdr = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect(ihdr.getUint32(16)).toBe(OG_SIZE.width);
    expect(ihdr.getUint32(20)).toBe(OG_SIZE.height);
  });

  it("renders Japanese kana, kanji, and simplified-only Han without .notdef tofu boxes", async () => {
    const requestedFamilies: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const parsed = new URL(requestUrl(input));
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

    // Each line renders real vector glyphs rather than Noto .notdef tofu boxes (26 cmds/char).
    const paths = [...svg.matchAll(/<path[^>]*d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toHaveLength(3);
    const cmdCounts = paths.map((d) => (d.match(/[MLHVQCTSAZ]/gi) ?? []).length);
    expect(cmdCounts[0]).toBeGreaterThan(250);
    expect(cmdCounts[1]).toBeGreaterThan(80);
    expect(cmdCounts[2]).toBeGreaterThan(60);

    // Re-rendering hits the LRU cache for cached families without refetching them.
    const fetchesBeforeRepeat = requestedFamilies.filter(
      (f) => f === "Noto Sans JP" || f === "Noto Sans SC",
    ).length;
    await renderOgSvg(element, { fontLoader: loader });
    expect(loader.stats().entries).toBe(3);
    expect(
      requestedFamilies.filter((f) => f === "Noto Sans JP" || f === "Noto Sans SC").length,
    ).toBe(fetchesBeforeRepeat);
  });

  it("renders non-Latin scripts (Arabic, Korean, symbols) via Satori while keeping cache bounded", async () => {
    const { fetchImpl, seenUrls } = googleFontsFetch();
    const maxEntries = 3;
    const maxBytes = sampleFont.byteLength * 2;
    const loader = createOgFontLoader({ fetchImpl, maxEntries, maxBytes });

    for (const title of [
      "القاهرة مشروع مياه",
      "서울 생태 복원",
      "Verified ★ Impact",
      "東京の森林再生",
    ]) {
      const svg = await renderOgSvg(card(title), { fontLoader: loader });
      expect(svg).toContain("<svg");
      expect(loader.stats().entries).toBeLessThanOrEqual(maxEntries);
      expect(loader.stats().bytes).toBeLessThanOrEqual(maxBytes);
    }

    expect(seenUrls.length).toBeGreaterThan(0);
    for (const url of seenUrls) {
      expect(["fonts.googleapis.com", "fonts.gstatic.com"]).toContain(new URL(url).hostname);
    }
  });

  it("isolates Satori's font loader across renders so fresh loaders are still called", async () => {
    const { fetchImpl } = googleFontsFetch(jpKanji);
    const firstLoader = createOgFontLoader({ fetchImpl });
    await renderOgSvg(card("東京"), { fontLoader: firstLoader });

    let freshCalls = 0;
    await renderOgSvg(card("東京"), {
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

  it("caps dynamic script loads per render with maxDynamicLoads", async () => {
    let dynamicCalls = 0;
    const countingLoader = {
      load: async () => {
        dynamicCalls += 1;
        return [];
      },
      stats: () => ({ entries: 0, bytes: 0 }),
      clear: () => {},
    };

    const svg = await renderOgSvg(card("東京 서울 القاهرة תל กรุงเทพ हिमालय ★"), {
      fontLoader: countingLoader,
      maxDynamicLoads: 2,
    });
    expect(svg).toContain("<svg");
    expect(dynamicCalls).toBeLessThanOrEqual(2);
  });

  it("aborts hanging upstream font fetches on timeout without breaking card rendering", async () => {
    const clock = useFixedClock();
    const controllers: AbortController[] = [];
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });

    const hangingLoader = createOgFontLoader({
      timeoutMs: 2_500,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        }),
    });

    const renderPromise = renderOgSvg(card("東京 ★ Timeout test"), { fontLoader: hangingLoader });
    // Flush microtasks so Satori reaches the loader and starts the hanging fetches.
    await clock.advance(0);
    expect(timeoutSpy).toHaveBeenCalledWith(2_500);
    expect(controllers.length).toBeGreaterThan(0);
    for (const controller of controllers) {
      controller.abort(new DOMException("Timed out", "TimeoutError"));
    }

    const svg = await renderPromise;
    expect(svg).toContain("<svg");
    expect(hangingLoader.stats().entries).toBe(0);
  });
});

describe("createOgFontLoader", () => {
  it("blocks emoji loads without making network requests", async () => {
    const { fetchImpl, seenUrls } = googleFontsFetch();
    const loader = createOgFontLoader({ fetchImpl });

    expect(await loader.load("emoji", "🌍")).toBe("");
    expect(seenUrls).toHaveLength(0);
  });

  it("enforces redirect: 'error' and AbortSignal on Google Fonts CSS and binary fetches", async () => {
    const seenInits: Array<{ host: string; redirect?: RequestRedirect; hasSignal: boolean }> = [];
    const { fetchImpl: baseFetch } = googleFontsFetch();
    const loader = createOgFontLoader({
      fetchImpl: async (input, init) => {
        seenInits.push({
          host: new URL(requestUrl(input)).hostname,
          redirect: init?.redirect,
          hasSignal: init?.signal instanceof AbortSignal,
        });
        return baseFetch(input, init);
      },
    });

    await loader.load("ja-JP", "森");
    expect(seenInits).toEqual([
      { host: "fonts.googleapis.com", redirect: "error", hasSignal: true },
      { host: "fonts.gstatic.com", redirect: "error", hasSignal: true },
    ]);
  });

  it("rejects untrusted, non-HTTPS, custom-port, credentialed, and suffix-spoofed font URLs in CSS", async () => {
    for (const badUrl of [
      "https://evil.example/steal.ttf",
      "http://fonts.gstatic.com/s/a.ttf",
      "https://fonts.gstatic.com:8443/s/a.ttf",
      "https://fonts.gstatic.com.evil.example/s/a.ttf",
      "https://user:pass@fonts.gstatic.com/s/a.ttf",
    ]) {
      const loader = createOgFontLoader({
        fetchImpl: async () =>
          new Response(`@font-face { src: url(${badUrl}) format('truetype'); }`, { status: 200 }),
      });

      expect(await loader.load("ja-JP", "森")).toEqual([]);
      expect(loader.stats().entries).toBe(0);
    }
  });

  it("rejects oversized font streams without Content-Length and does not cache them", async () => {
    const loader = createOgFontLoader({
      maxSingleFontBytes: 16,
      fetchImpl: async (input) => {
        if (new URL(requestUrl(input)).hostname === "fonts.googleapis.com") {
          return new Response(
            "@font-face { src: url(https://fonts.gstatic.com/s/big.ttf) format('truetype'); }",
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

    expect(await loader.load("ja-JP", "森")).toEqual([]);
    expect(loader.stats().entries).toBe(0);
  });

  it("deduplicates reordered character sets and coalesces concurrent in-flight fetches", async () => {
    const { fetchImpl, getCssCalls } = googleFontsFetch();
    const loader = createOgFontLoader({ fetchImpl, maxEntries: 8 });

    await Promise.all([loader.load("ja-JP", "森木"), loader.load("ja-JP", "木森森")]);
    expect(getCssCalls()).toBe(1);

    await loader.load("ja-JP", "木森");
    expect(getCssCalls()).toBe(1);
  });

  it("evicts least-recently-used entries under maxEntries", async () => {
    const { fetchImpl, getCssCalls } = googleFontsFetch();
    const loader = createOgFontLoader({
      fetchImpl,
      maxEntries: 2,
      maxBytes: sampleFont.byteLength * 10,
    });

    await loader.load("ja-JP", "森");
    await loader.load("ja-JP", "木");
    expect(getCssCalls()).toBe(2);

    // Touch "森" so "木" becomes least-recently-used.
    await loader.load("ja-JP", "森");
    expect(getCssCalls()).toBe(2);

    // Loading "川" evicts "木" while keeping "森" cached.
    await loader.load("ja-JP", "川");
    expect(loader.stats().entries).toBe(2);
    expect(getCssCalls()).toBe(3);

    await loader.load("ja-JP", "森");
    expect(getCssCalls()).toBe(3);

    // "木" was evicted so it must be refetched.
    await loader.load("ja-JP", "木");
    expect(getCssCalls()).toBe(4);
  });

  it("enforces maxBytes bounds during a multi-family Han load while still returning all loaded fonts", async () => {
    const { fetchImpl } = googleFontsFetch();
    const maxBytes = sampleFont.byteLength * 2;
    const loader = createOgFontLoader({
      fetchImpl,
      maxEntries: 2,
      maxBytes,
    });

    const fonts = await loader.load("ja-JP|zh-CN|zh-TW|zh-HK", "東");
    expect(Array.isArray(fonts) ? fonts : []).toHaveLength(4);
    expect(loader.stats().entries).toBeLessThanOrEqual(2);
    expect(loader.stats().bytes).toBeLessThanOrEqual(maxBytes);
  });

  it("assigns case-distinct lowercased font names to cased subsets", async () => {
    const { fetchImpl } = googleFontsFetch();
    const loader = createOgFontLoader({ fetchImpl });

    const upper = await loader.load("unknown", "Δ");
    const lower = await loader.load("unknown", "δ");
    expect(Array.isArray(upper) && Array.isArray(lower)).toBe(true);
    if (Array.isArray(upper) && Array.isArray(lower)) {
      expect(upper[0]?.name.toLowerCase()).not.toBe(lower[0]?.name.toLowerCase());
    }
  });
});
