// Deterministic property & adversarial fuzz tests for untrusted-input parsers
// and validators in `src/lib/`. Uses a pure seeded Mulberry32 PRNG (no
// Math.random, no clocks, no mocks) so failures are 100% reproducible.

import { describe, expect, it } from "vitest";
import { type Block, type ListItem, leadOf, richTextOf, spansOf } from "./records/rich-text";
import { isAtUri, isDid, isEmail, isHandle, isRkey, returnPath } from "./records/validate";
import { normalizeUrl, safeUrl, withoutTrailingSlashes } from "./safe-url";

/** Pure deterministic 32-bit PRNG (Mulberry32) — avoids Math.random(). */
function createRng(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const string = (alphabet: string, maxLen: number) => {
    const len = int(0, maxLen);
    let out = "";
    for (let i = 0; i < len; i++) out += alphabet[Math.floor(next() * alphabet.length)];
    return out;
  };
  return { next, int, pick, string };
}

const PROTOTYPE_KEYS = [
  "toString",
  "valueOf",
  "constructor",
  "__proto__",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
] as const;

const DANGEROUS_URLS = [
  "javascript:alert(1)",
  "JAVASCRIPT:alert(1)",
  "  javascript:alert(1)",
  "java\tscript:alert(1)",
  "java\nscript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "DATA:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
  "vbscript:msgbox(1)",
  "file:///etc/passwd",
  "blob:https://example.com/1234",
  "mailto:test@example.com",
  "//evil.com/path",
  "///evil.com/path",
  "/\\evil.com",
  "\\evil.com",
  "/.//evil.com",
  "/..//evil.com",
  "/a/..//evil.com",
  "/%2f/evil.com",
  "/sign-in?returnTo=//evil.com",
  "/sign-in?returnTo=/.//evil.com",
  "/sign-in?returnTo=https://evil.com",
  "/sign-in/callback?returnTo=//evil.com",
  "https://",
  "http://",
  "https://user:pass@evil.com/path",
  "http://example.com/mixed",
] as const;

const CONTROL_AND_BIDI = [
  "\u0000",
  "a\u0000b",
  "\r\n",
  "\u202eevil.com",
  "\u200bhttps://example.com",
  "\uFEFFhttps://example.com",
  "\uD800",
  "\uDFFF",
  "🌲🔥🌍\u200d🚀",
] as const;

const REDOS_AND_EXTREME = [
  "",
  "   ",
  "a".repeat(20_000),
  `${"a".repeat(5_000)}@${"b".repeat(5_000)}.${"c".repeat(5_000)}`,
  `${"/".repeat(20_000)}a`,
  `https://example.com/${"/".repeat(20_000)}`,
  " ".repeat(20_000),
  "9".repeat(400),
  `-${"9".repeat(400)}`,
  `did:plc:${"a".repeat(5_000)}`,
  `at://did:plc:abc/${"a.".repeat(2_000)}b/rkey`,
] as const;

const ADVERSARIAL_STRINGS: readonly string[] = [
  ...PROTOTYPE_KEYS,
  ...DANGEROUS_URLS,
  ...CONTROL_AND_BIDI,
  ...REDOS_AND_EXTREME,
];

const ADVERSARIAL_UNKNOWNS: readonly unknown[] = [
  ...ADVERSARIAL_STRINGS,
  null,
  undefined,
  true,
  false,
  0,
  -0,
  42,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  {},
  [],
  { toString: 1 },
  { valueOf: null },
  Object.create(null),
  Symbol("untrusted"),
];

const FUZZ_ALPHABET = "abcXYZ01239:/\\.@?#-_%! \t\n\r\u0000\u202e🌲" + "javascript:data://evil.com";

function assertSafeHttpUrl(url: string, httpsOnly = false) {
  expect(url.startsWith("//")).toBe(false);
  const parsed = new URL(url);
  if (httpsOnly) {
    expect(parsed.protocol).toBe("https:");
  } else {
    expect(["http:", "https:"]).toContain(parsed.protocol);
  }
}

function measureList(items: ListItem[], depth = 1): { maxDepth: number; total: number } {
  let maxDepth = depth;
  let total = 0;
  for (const item of items) {
    total += 1;
    for (const span of item.spans) {
      if (span.href !== undefined) assertSafeHttpUrl(span.href);
    }
    if (item.children.length > 0) {
      const sub = measureList(item.children, depth + 1);
      maxDepth = Math.max(maxDepth, sub.maxDepth);
      total += sub.total;
    }
    if (item.orderedChildren && item.orderedChildren.length > 0) {
      const sub = measureList(item.orderedChildren, depth + 1);
      maxDepth = Math.max(maxDepth, sub.maxDepth);
      total += sub.total;
    }
  }
  return { maxDepth, total };
}

function assertValidRichText(blocks: Block[] | null) {
  if (blocks === null) return;
  expect(blocks.length).toBeLessThanOrEqual(500);
  if (blocks.length > 0) {
    expect(blocks[0].kind).not.toBe("rule");
    expect(blocks.at(-1)?.kind).not.toBe("rule");
  }
  for (const block of blocks) {
    if ("spans" in block) {
      for (const span of block.spans) {
        if (span.href !== undefined) assertSafeHttpUrl(span.href);
      }
    } else if (block.kind === "embed") {
      assertSafeHttpUrl(block.href);
    } else if (block.kind === "image") {
      if (block.aspectRatio) {
        expect(Number.isInteger(block.aspectRatio.width)).toBe(true);
        expect(Number.isInteger(block.aspectRatio.height)).toBe(true);
        expect(block.aspectRatio.width).toBeGreaterThan(0);
        expect(block.aspectRatio.height).toBeGreaterThan(0);
      }
    } else if (block.kind === "list" || block.kind === "orderedList") {
      const stats = measureList(block.items);
      expect(stats.maxDepth).toBeLessThanOrEqual(8);
      expect(stats.total).toBeLessThanOrEqual(500);
    }
  }
}

describe("untrusted input fuzzing: safe-url", () => {
  it("never throws and never accepts non-http(s) URLs across adversarial and fuzzed inputs", () => {
    const rng = createRng(0x5afe0001);
    const prefixes = [
      "",
      "http://",
      "https://",
      "javascript:",
      "data:text/html,",
      "//",
      "/\\",
      "ftp://",
      "mailto:",
      " ",
    ];

    const inputs: unknown[] = [...ADVERSARIAL_UNKNOWNS];
    for (let i = 0; i < 400; i++) {
      inputs.push(`${rng.pick(prefixes)}${rng.string(FUZZ_ALPHABET, 48)}`);
    }

    for (const input of inputs) {
      const anyHttp = safeUrl(input, false);
      if (anyHttp !== null) assertSafeHttpUrl(anyHttp, false);

      const httpsOnly = safeUrl(input, true);
      if (httpsOnly !== null) assertSafeHttpUrl(httpsOnly, true);

      const normalized = normalizeUrl(input);
      if (normalized !== null) {
        assertSafeHttpUrl(normalized, false);
        expect(/\s/.test(normalized)).toBe(false);
        expect(safeUrl(normalized)).toBe(normalized);
      }
    }
  });

  it("strips trailing slashes in linear time without backtracking on huge slash runs", () => {
    const huge = `https://example.com/${"/".repeat(50_000)}`;
    expect(withoutTrailingSlashes(huge)).toBe("https://example.com");
    expect(withoutTrailingSlashes("/".repeat(50_000))).toBe("");
  });
});

describe("untrusted input fuzzing: record validators & returnPath", () => {
  it("never throws on adversarial or fuzzed strings and enforces strict format invariants", () => {
    const rng = createRng(0x7a11da7e);
    const prefixes = [
      "",
      "did:plc:",
      "did:web:",
      "did:key:",
      "at://did:plc:abc123/",
      "/",
      "//",
      "/.//",
      "/sign-in?returnTo=",
      "user@",
    ];

    const strings: string[] = [...ADVERSARIAL_STRINGS];
    for (let i = 0; i < 400; i++) {
      strings.push(`${rng.pick(prefixes)}${rng.string(FUZZ_ALPHABET, 64)}`);
    }

    for (const value of strings) {
      const didOk = isDid(value);
      expect(typeof didOk).toBe("boolean");
      if (didOk) expect(value).toMatch(/^did:(plc|web):/);

      const uriOk = isAtUri(value);
      expect(typeof uriOk).toBe("boolean");
      if (uriOk) {
        expect(value.startsWith("at://")).toBe(true);
        expect(value.slice(5).split("/")).toHaveLength(3);
      }

      expect(typeof isRkey(value)).toBe("boolean");
      expect(typeof isHandle(value)).toBe("boolean");
      expect(typeof isEmail(value)).toBe("boolean");
    }
  });

  it("returnPath always returns a safe same-origin non-sign-in path for all untrusted inputs", () => {
    const rng = createRng(0x0000cafe);
    const prefixes = [
      "",
      "/",
      "//",
      "/\\",
      "/.//",
      "/..//",
      "/%2f/",
      "/sign-in",
      "/sign-in?returnTo=",
      "/sign-in/x?returnTo=",
      "https://evil.com",
      "javascript:",
    ];

    const inputs: unknown[] = [...ADVERSARIAL_UNKNOWNS];
    for (let i = 0; i < 400; i++) {
      inputs.push(`${rng.pick(prefixes)}${rng.string(FUZZ_ALPHABET, 40)}`);
    }

    for (const input of inputs) {
      const safe = returnPath(input);
      expect(safe.startsWith("/")).toBe(true);
      expect(safe.startsWith("//")).toBe(false);
      expect(safe).not.toMatch(/[\s\\]/);
      const resolved = new URL(safe, "http://localhost");
      expect(resolved.origin).toBe("http://localhost");
      expect(resolved.pathname.startsWith("//")).toBe(false);
      expect(resolved.pathname).not.toBe("/sign-in");
      expect(resolved.pathname.startsWith("/sign-in/")).toBe(false);
    }
  });
});

describe("untrusted input fuzzing: rich-text & Leaflet documents", () => {
  it("spansOf handles arbitrary fuzzed facets, multibyte UTF-8, and huge facet counts safely", () => {
    const rng = createRng(0x50a45001);
    const featureTypes = [
      "pub.leaflet.richtext.facet#bold",
      "pub.leaflet.richtext.facet#italic",
      "pub.leaflet.richtext.facet#underline",
      "pub.leaflet.richtext.facet#link",
      "unknown.facet#type",
      ...PROTOTYPE_KEYS,
    ];
    const linkCandidates = [
      "https://certified.app/ok",
      "http://example.com",
      ...DANGEROUS_URLS,
      `https://example.com/${"a".repeat(3_000)}`,
    ];

    for (let i = 0; i < 150; i++) {
      const plaintext = rng.string("abc def 🌲🌍\n\t\u202e<>\"'", 80);
      const facetCount = rng.int(0, 25);
      const facets: unknown[] = [];
      for (let f = 0; f < facetCount; f++) {
        if (rng.int(0, 6) === 0) {
          facets.push(rng.pick(ADVERSARIAL_UNKNOWNS));
          continue;
        }
        const byteStart = rng.pick([
          rng.int(-10, 120),
          Number.NaN,
          Number.POSITIVE_INFINITY,
          { toString: 1 },
          "10",
        ]);
        const byteEnd = rng.pick([
          rng.int(-10, 120),
          Number.NaN,
          Number.POSITIVE_INFINITY,
          { valueOf: null },
        ]);
        const featureCount = rng.int(0, 5);
        const features = Array.from({ length: featureCount }, () => ({
          $type: rng.pick(featureTypes),
          uri: rng.pick(linkCandidates),
        }));
        facets.push({ index: { byteStart, byteEnd }, features });
      }

      const spans = spansOf(plaintext, facets);
      expect(Array.isArray(spans)).toBe(true);
      for (const span of spans) {
        expect(span.text.length).toBeGreaterThan(0);
        if (span.href !== undefined) assertSafeHttpUrl(span.href);
      }
    }

    // Oversized plaintext + huge facet array stay bounded and complete quickly.
    const hugeFacets = Array.from({ length: 2_500 }, (_, i) => ({
      index: { byteStart: i, byteEnd: i + 10 },
      features: [
        { $type: "pub.leaflet.richtext.facet#bold" },
        {
          $type: "pub.leaflet.richtext.facet#link",
          uri: i % 2 === 0 ? "javascript:alert(1)" : "https://certified.app/ok",
        },
      ],
    }));
    const hugeSpans = spansOf("a".repeat(120_000), hugeFacets);
    expect(hugeSpans.reduce((sum, s) => sum + s.text.length, 0)).toBe(100_000);
    for (const span of hugeSpans) {
      if (span.href !== undefined) assertSafeHttpUrl(span.href);
    }
  });

  it("richTextOf and leadOf never throw on adversarial shapes, deep nesting, or huge block arrays", () => {
    const ownerDid = "did:plc:owner1111111111111111111";

    // Arbitrary unknown primitives, objects, prototype keys
    for (const input of ADVERSARIAL_UNKNOWNS) {
      const doc = richTextOf(input, ownerDid);
      assertValidRichText(doc);
      expect(() => leadOf(typeof input === "string" ? input : null, doc)).not.toThrow();
    }

    // Deeply nested list (depth 20) must be clamped to MAX_LIST_DEPTH (8)
    type RawListItem = { content: { plaintext: string }; children: RawListItem[] };
    let deepNode: RawListItem = { content: { plaintext: "leaf" }, children: [] };
    for (let d = 0; d < 20; d++) {
      deepNode = { content: { plaintext: `level-${d}` }, children: [deepNode] };
    }
    const deepDoc = richTextOf(
      {
        blocks: [
          { block: { $type: "pub.leaflet.blocks.unorderedList", children: [deepNode] } },
          {
            block: {
              $type: "pub.leaflet.blocks.iframe",
              url: "javascript:alert(1)",
              aspectRatio: { width: { toString: 1 }, height: Number.POSITIVE_INFINITY },
            },
          },
          {
            block: {
              $type: "pub.leaflet.blocks.iframe",
              url: "https://example.com/embed",
              aspectRatio: { width: Number.POSITIVE_INFINITY, height: Number.NaN },
            },
          },
          {
            block: {
              $type: "pub.leaflet.blocks.header",
              level: { toString: 1 },
              plaintext: "Title",
            },
          },
        ],
      },
      ownerDid,
    );
    assertValidRichText(deepDoc);

    // Huge block list (1,000 blocks) + huge list items (1,000 items) stay bounded.
    const hugeBlocks = Array.from({ length: 1_000 }, (_, i) => ({
      block: {
        $type: "pub.leaflet.blocks.text",
        plaintext: `Paragraph ${i}`,
        facets: [
          {
            index: { byteStart: 0, byteEnd: 5 },
            features: [{ $type: "pub.leaflet.richtext.facet#link", uri: "data:text/html,x" }],
          },
        ],
      },
    }));
    const hugeDoc = richTextOf({ blocks: hugeBlocks }, ownerDid);
    assertValidRichText(hugeDoc);
    expect(hugeDoc?.length).toBe(500);

    const hugeListDoc = richTextOf(
      {
        blocks: [
          {
            block: {
              $type: "pub.leaflet.blocks.orderedList",
              startIndex: { toString: 1 },
              children: Array.from({ length: 1_000 }, (_, i) => ({
                content: { plaintext: `Item ${i}` },
              })),
            },
          },
        ],
      },
      ownerDid,
    );
    assertValidRichText(hugeListDoc);
    expect(hugeListDoc?.[0]?.kind).toBe("orderedList");
    if (hugeListDoc?.[0]?.kind === "orderedList") {
      expect(hugeListDoc[0].items.length).toBe(500);
    }

    // Randomized Leaflet document fuzzing
    const rng = createRng(0x1eaf1e70);
    const blockTypes = [
      "pub.leaflet.blocks.text",
      "pub.leaflet.blocks.header",
      "pub.leaflet.blocks.blockquote",
      "pub.leaflet.blocks.unorderedList",
      "pub.leaflet.blocks.orderedList",
      "pub.leaflet.blocks.horizontalRule",
      "pub.leaflet.blocks.image",
      "pub.leaflet.blocks.iframe",
      ...PROTOTYPE_KEYS,
    ];
    for (let i = 0; i < 100; i++) {
      const blocks = Array.from({ length: rng.int(0, 12) }, () => ({
        block: {
          $type: rng.pick(blockTypes),
          plaintext: rng.pick([rng.string(FUZZ_ALPHABET, 40), ...ADVERSARIAL_UNKNOWNS]),
          facets: rng.pick([
            [
              {
                index: { byteStart: 0, byteEnd: 10 },
                features: [
                  {
                    $type: "pub.leaflet.richtext.facet#link",
                    uri: rng.pick(DANGEROUS_URLS),
                  },
                ],
              },
            ],
            null,
            "bad",
          ]),
          url: rng.pick([...DANGEROUS_URLS, "https://certified.app/ok", null, { toString: 1 }]),
          level: rng.pick([1, 2, 3, 99, -1, Number.NaN, { toString: 1 }]),
          aspectRatio: rng.pick([
            { width: 16, height: 9 },
            { width: -1, height: 0 },
            { width: Number.POSITIVE_INFINITY, height: 10 },
            { width: { toString: 1 }, height: null },
            null,
          ]),
        },
      }));
      const parsed = richTextOf({ blocks }, rng.pick([ownerDid, "not-a-did", undefined]));
      assertValidRichText(parsed);
      const short = rng.string(FUZZ_ALPHABET, 30);
      const lead = leadOf(short, parsed);
      expect(lead === null || lead === short).toBe(true);
    }
  });
});
