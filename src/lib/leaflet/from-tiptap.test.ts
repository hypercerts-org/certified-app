import { describe, expect, it } from "vitest";
import { isAllowedEmbedHost, normaliseEmbedUrl } from "./embed-url";
import { tiptapToLinearDocument } from "./from-tiptap";
import { linearDocumentToTipTap } from "./to-tiptap";
import {
  BLOCK_HEADER,
  BLOCK_IFRAME,
  BLOCK_OL,
  BLOCK_TEXT,
  BLOCK_UL,
  type OrderedListBlock,
  type UnorderedListBlock,
} from "./types";

describe("Leaflet TipTap conversion", () => {
  it("emits lexicon-valid list items with $type and correct nested list child keys", () => {
    const doc = tiptapToLinearDocument({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Goals" }],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Parent bullet" }] },
                {
                  type: "orderedList",
                  content: [
                    {
                      type: "listItem",
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: "Nested step 1" }] },
                        {
                          type: "bulletList",
                          content: [
                            {
                              type: "listItem",
                              content: [
                                {
                                  type: "paragraph",
                                  content: [{ type: "text", text: "Leaf bullet" }],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(doc.blocks).toHaveLength(2);
    expect(doc.blocks[0].block).toMatchObject({
      $type: BLOCK_HEADER,
      level: 2,
      plaintext: "Goals",
    });

    const ul = doc.blocks[1].block as UnorderedListBlock;
    expect(ul.$type).toBe(BLOCK_UL);
    expect(ul.children[0].content.$type).toBe(BLOCK_TEXT);
    expect(ul.children[0].content.plaintext).toBe("Parent bullet");
    expect(ul.children[0].orderedListChildren?.$type).toBe(BLOCK_OL);

    const nestedOl = ul.children[0].orderedListChildren as OrderedListBlock;
    expect(nestedOl.children[0].content.$type).toBe(BLOCK_TEXT);
    expect(nestedOl.children[0].content.plaintext).toBe("Nested step 1");
    expect(nestedOl.children[0].unorderedListChildren?.children[0].content.plaintext).toBe(
      "Leaf bullet",
    );

    // Round-trip back to TipTap preserves nested ordered & unordered lists.
    const roundTripped = linearDocumentToTipTap(doc);
    expect(tiptapToLinearDocument(roundTripped)).toEqual(doc);
  });

  it("drops disallowed iframe embed URLs on serialization", () => {
    const doc = tiptapToLinearDocument({
      type: "doc",
      content: [
        {
          type: "leafletIframe",
          attrs: { url: "https://evil.example/embed/123", aspectWidth: 16, aspectHeight: 9 },
        },
        {
          type: "leafletIframe",
          attrs: {
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            aspectWidth: 16,
            aspectHeight: 9,
          },
        },
      ],
    });

    expect(doc.blocks).toHaveLength(1);
    expect(doc.blocks[0].block).toMatchObject({
      $type: BLOCK_IFRAME,
      url: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    });
  });
});

describe("Leaflet embed URL allowlist", () => {
  it("accepts canonical YouTube and Vimeo embed URLs", () => {
    expect(normaliseEmbedUrl("https://youtu.be/dQw4w9WgXcQ")?.embedUrl).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(normaliseEmbedUrl("https://vimeo.com/123456789")?.embedUrl).toBe(
      "https://player.vimeo.com/video/123456789?dnt=1",
    );
    expect(isAllowedEmbedHost("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe(true);
    expect(isAllowedEmbedHost("https://player.vimeo.com/video/123456789")).toBe(true);
  });

  it("rejects credentials, non-default ports, and non-embed paths on allowed hosts", () => {
    expect(isAllowedEmbedHost("https://user:pass@www.youtube.com/embed/dQw4w9WgXcQ")).toBe(false);
    expect(isAllowedEmbedHost("https://www.youtube.com:8443/embed/dQw4w9WgXcQ")).toBe(false);
    expect(isAllowedEmbedHost("https://www.youtube.com/redirect?q=https://evil.example")).toBe(
      false,
    );
    expect(isAllowedEmbedHost("https://player.vimeo.com/evil/123")).toBe(false);
    expect(isAllowedEmbedHost("javascript:alert(1)")).toBe(false);
  });
});
