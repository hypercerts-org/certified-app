import { describe, expect, it, vi } from "vitest";
import * as safeUrlModule from "@/lib/safe-url";
import { getLead, toEditableText, toRichText, toSpans } from "./rich-text";

const facet = (byteStart: number, byteEnd: number, ...features: object[]) => ({
  index: { byteStart, byteEnd },
  features,
});
const bold = { $type: "pub.leaflet.richtext.facet#bold" };
const link = (uri: string) => ({ $type: "pub.leaflet.richtext.facet#link", uri });

describe("toSpans", () => {
  it("splits text at facet boundaries", () => {
    expect(toSpans("Hello world", [facet(6, 11, bold)])).toEqual([
      { text: "Hello " },
      { text: "world", bold: true },
    ]);
  });

  it("counts offsets in UTF-8 bytes", () => {
    // "é" is two bytes: "Café " is 6 bytes long.
    expect(toSpans("Café ok", [facet(6, 8, bold)])).toEqual([
      { text: "Café " },
      { text: "ok", bold: true },
    ]);
  });

  it("keeps only http(s) links", () => {
    expect(
      toSpans("a b", [
        facet(0, 1, link("javascript:alert(1)")),
        facet(2, 3, link("https://x.org")),
      ]),
    ).toEqual([{ text: "a " }, { text: "b", href: "https://x.org" }]);
  });

  it("ignores facets outside the text", () => {
    expect(toSpans("hi", [facet(5, 9, bold)])).toEqual([{ text: "hi" }]);
  });

  // Records are written by anyone, and their Lexicon doesn't check a text of a
  // `$type` it doesn't name. Where a number belongs, an object
  // (`{ "toString": 1 }` in a record's JSON) is no number: an error here fails
  // every page that shows the record.
  it("ignores a facet whose offsets aren't numbers, without throwing", () => {
    const junk = { toString: 1, valueOf: 1 };
    expect(
      toSpans("Hello world", [
        { index: { byteStart: junk, byteEnd: 5 }, features: [bold] },
        { index: { byteStart: 0, byteEnd: [junk] }, features: [bold] },
        facet(6, 11, bold),
      ]),
    ).toEqual([{ text: "Hello " }, { text: "world", bold: true }]);
  });

  it("lets later overlapping links win and reverts cleanly when they end", () => {
    expect(
      toSpans("abcdef", [
        facet(0, 6, link("https://outer.example")),
        facet(2, 4, bold, link("https://inner.example")),
      ]),
    ).toEqual([
      { text: "ab", href: "https://outer.example" },
      { text: "cd", bold: true, href: "https://inner.example" },
      { text: "ef", href: "https://outer.example" },
    ]);
  });

  it("evaluates toSafeUrl once per facet (O(M), not O(M^2)) and caps excess facets", () => {
    const spy = vi.spyOn(safeUrlModule, "toSafeUrl");
    const text = "a".repeat(2_050);
    const facets = Array.from({ length: 1_500 }, (_, i) =>
      facet(i, 2_050 - i, link(`https://example.org/${i}`)),
    );
    const spans = toSpans(text, facets);

    // 1,000 kept facets -> 1,000 toSafeUrl calls (quadratic would be ~1,000,000).
    expect(spy).toHaveBeenCalledTimes(1_000);
    // Facet #999 (the last within the 1,000 cap) covers the centre; #1000+ are ignored.
    expect(spans.some((s) => s.href === "https://example.org/999")).toBe(true);
    expect(spans.some((s) => s.href === "https://example.org/1000")).toBe(false);
  });

  it("caps excessive blocks and list items in untrusted Leaflet documents", () => {
    const blocks = Array.from({ length: 600 }, (_, i) => ({
      block: { $type: "pub.leaflet.blocks.text", plaintext: `Block ${i}` },
    }));
    expect(toRichText({ blocks })?.length).toBe(500);

    const children = Array.from({ length: 600 }, (_, i) => ({
      content: { $type: "pub.leaflet.blocks.text", plaintext: `Item ${i}` },
    }));
    const parsed = toRichText({
      blocks: [{ block: { $type: "pub.leaflet.blocks.unorderedList", children } }],
    });
    expect(parsed?.[0]?.kind === "list" && parsed[0].items.length).toBe(500);
  });
});

describe("toRichText", () => {
  it("reads a Leaflet document's blocks", () => {
    const doc = {
      $type: "pub.leaflet.pages.linearDocument",
      blocks: [
        { block: { $type: "pub.leaflet.blocks.horizontalRule" } },
        { block: { $type: "pub.leaflet.blocks.header", level: 2, plaintext: "Title" } },
        { block: { $type: "pub.leaflet.blocks.text", plaintext: "Body" } },
        { block: { $type: "pub.leaflet.blocks.text", plaintext: "  " } },
        {
          block: {
            $type: "pub.leaflet.blocks.unorderedList",
            children: [{ content: { $type: "pub.leaflet.blocks.text", plaintext: "One" } }],
          },
        },
        { block: { $type: "pub.leaflet.blocks.iframe", url: "https://video.example/embed/1" } },
        { block: { $type: "pub.leaflet.blocks.image" } },
      ],
    };
    expect(toRichText(doc)).toEqual([
      { kind: "heading", level: 2, spans: [{ text: "Title" }] },
      { kind: "paragraph", spans: [{ text: "Body" }] },
      { kind: "list", items: [{ spans: [{ text: "One" }], children: [] }] },
      { kind: "embed", href: "https://video.example/embed/1" },
    ]);
  });

  // As for a facet's offsets: a heading's level, a list's first number and a
  // picture's proportions are left out when they aren't numbers.
  it("reads a document whose number fields hold objects, without throwing", () => {
    const junk = { toString: 1, valueOf: 1 };
    const did = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
    const cid = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
    const url = "https://video.example/embed/1";
    const children = [{ content: { $type: "pub.leaflet.blocks.text", plaintext: "One" } }];
    const aspectRatio = { width: junk, height: [junk] };
    const doc = {
      blocks: [
        { block: { $type: "pub.leaflet.blocks.header", level: junk, plaintext: "Title" } },
        { block: { $type: "pub.leaflet.blocks.orderedList", startIndex: junk, children } },
        { block: { $type: "pub.leaflet.blocks.iframe", url, aspectRatio } },
        { block: { $type: "pub.leaflet.blocks.image", image: { ref: cid }, aspectRatio } },
      ],
    };
    expect(toRichText(doc, did)).toEqual([
      { kind: "heading", level: 3, spans: [{ text: "Title" }] },
      { kind: "orderedList", items: [{ spans: [{ text: "One" }], children: [] }] },
      { kind: "embed", href: url },
      { kind: "image", src: expect.stringContaining(cid) },
    ]);
  });

  it("reads plain text as paragraphs", () => {
    expect(
      toRichText({ $type: "org.hypercerts.defs#descriptionString", value: "One\nline\n\nTwo" }),
    ).toEqual([
      { kind: "paragraph", spans: [{ text: "One\nline" }] },
      { kind: "paragraph", spans: [{ text: "Two" }] },
    ]);
  });

  it("is null without text", () => {
    expect(toRichText(undefined)).toBeNull();
    expect(toRichText({ blocks: [] })).toBeNull();
  });
});

describe("toEditableText and getLead", () => {
  it("formats rich text blocks into editable plain text", () => {
    expect(
      toEditableText([
        { kind: "heading", level: 2, spans: [{ text: "Summary" }] },
        { kind: "list", items: [{ spans: [{ text: "First" }], children: [] }] },
        { kind: "embed", href: "https://video.example/1" },
      ]),
    ).toBe("Summary\n\n- First\n\nhttps://video.example/1");
  });

  const long = toRichText("Restores a patch of land. More follows.");

  it("leaves out a short description the long text opens with", () => {
    expect(getLead("Restores a patch…", long)).toBeNull();
    expect(getLead("restores a   patch of land.", long)).toBeNull();
  });

  it("keeps a short description that says something else", () => {
    expect(getLead("A garden project.", long)).toBe("A garden project.");
    expect(getLead("A garden project.", null)).toBe("A garden project.");
  });
});
