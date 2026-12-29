import { describe, expect, it } from "vitest";
import { isEmptyLinearDocument, parseLinearDocument } from "./guards";
import { BLOCK_HEADER, BLOCK_IFRAME, BLOCK_IMAGE, BLOCK_TEXT, LINEAR_DOC_TYPE } from "./types";

describe("parseLinearDocument", () => {
  it("accepts well-formed Leaflet linear documents including deeply nested mixed lists with facets", () => {
    const nestedMixedList = {
      $type: LINEAR_DOC_TYPE,
      blocks: [
        {
          block: {
            $type: "pub.leaflet.blocks.unorderedList",
            children: [
              {
                content: { $type: BLOCK_TEXT, plaintext: "Outer", facets: [] },
                orderedListChildren: {
                  $type: "pub.leaflet.blocks.orderedList",
                  children: [
                    {
                      content: {
                        $type: BLOCK_TEXT,
                        plaintext: "Nested bold",
                        facets: [
                          {
                            index: { byteStart: 0, byteEnd: 6 },
                            features: [{ $type: "pub.leaflet.richtext.facet#bold" }],
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    };
    const doc = parseLinearDocument(nestedMixedList);
    expect(doc).not.toBeNull();
    expect(doc?.blocks).toHaveLength(1);
  });

  it("normalizes legacy bare-blocks objects to the canonical linearDocument $type", () => {
    const doc = parseLinearDocument({
      blocks: [{ block: { $type: BLOCK_TEXT, plaintext: "Legacy" } }],
    });
    expect(doc).toEqual({
      $type: LINEAR_DOC_TYPE,
      blocks: [{ block: { $type: BLOCK_TEXT, plaintext: "Legacy" } }],
    });
  });

  it("rejects malformed block entries and pathologically nested structures before jsonToLex", () => {
    expect(parseLinearDocument(null)).toBeNull();
    expect(parseLinearDocument([])).toBeNull();
    expect(parseLinearDocument({ $type: "other.type", blocks: [] })).toBeNull();
    expect(parseLinearDocument({ $type: LINEAR_DOC_TYPE, blocks: [null] })).toBeNull();
    expect(parseLinearDocument({ $type: LINEAR_DOC_TYPE, blocks: [{ block: {} }] })).toBeNull();

    // Build a 25-level deep nested list (>40 container levels, exceeding MAX_LEAFLET_DEPTH).
    let nested: Record<string, unknown> = {
      content: { $type: BLOCK_TEXT, plaintext: "deep" },
    };
    for (let i = 0; i < 25; i += 1) {
      nested = { content: { $type: BLOCK_TEXT, plaintext: `lvl-${i}` }, children: [nested] };
    }
    const overDeep = {
      $type: LINEAR_DOC_TYPE,
      blocks: [{ block: { $type: "pub.leaflet.blocks.unorderedList", children: [nested] } }],
    };
    expect(parseLinearDocument(overDeep)).toBeNull();
  });
});

describe("isEmptyLinearDocument", () => {
  it("treats null, blank strings, and documents with only blank text as empty", () => {
    expect(isEmptyLinearDocument(null)).toBe(true);
    expect(isEmptyLinearDocument(undefined)).toBe(true);
    expect(isEmptyLinearDocument("   ")).toBe(true);
    expect(isEmptyLinearDocument({ $type: LINEAR_DOC_TYPE, blocks: [] })).toBe(true);
    expect(
      isEmptyLinearDocument({
        $type: LINEAR_DOC_TYPE,
        blocks: [{ block: { $type: BLOCK_TEXT, plaintext: "   " } }],
      }),
    ).toBe(true);
  });

  it("treats text, header, image, and iframe blocks with content as non-empty", () => {
    expect(isEmptyLinearDocument("Hello")).toBe(false);
    expect(
      isEmptyLinearDocument({
        $type: LINEAR_DOC_TYPE,
        blocks: [{ block: { $type: BLOCK_HEADER, plaintext: "Heading" } }],
      }),
    ).toBe(false);
    expect(
      isEmptyLinearDocument({
        $type: LINEAR_DOC_TYPE,
        blocks: [{ block: { $type: BLOCK_IMAGE } }],
      }),
    ).toBe(false);
    expect(
      isEmptyLinearDocument({
        $type: LINEAR_DOC_TYPE,
        blocks: [{ block: { $type: BLOCK_IFRAME, url: "https://example.org" } }],
      }),
    ).toBe(false);
  });
});
