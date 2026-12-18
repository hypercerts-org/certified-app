import { describe, expect, it } from "vitest";
import { asLinearDocument } from "./guards";
import { BLOCK_TEXT, LINEAR_DOC_TYPE } from "./types";

describe("asLinearDocument", () => {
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
    const doc = asLinearDocument(nestedMixedList);
    expect(doc).not.toBeNull();
    expect(doc?.blocks).toHaveLength(1);
  });

  it("rejects malformed block entries and pathologically nested structures before jsonToLex", () => {
    expect(asLinearDocument({ $type: LINEAR_DOC_TYPE, blocks: [null] })).toBeNull();
    expect(asLinearDocument({ $type: LINEAR_DOC_TYPE, blocks: [{ block: {} }] })).toBeNull();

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
    expect(asLinearDocument(overDeep)).toBeNull();
  });
});
