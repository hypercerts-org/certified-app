import { describe, expect, it, vi } from "vitest";
import * as safeUrlModule from "@/lib/safe-url";
import { linearDocumentToTipTap } from "./to-tiptap";
import {
  BLOCK_TEXT,
  FEATURE_BOLD,
  FEATURE_ITALIC,
  FEATURE_LINK,
  type LinearDocument,
} from "./types";

describe("linearDocumentToTipTap", () => {
  it("converts overlapping bold, italic, safe links, and newlines to TipTap inline nodes", () => {
    const doc: LinearDocument = {
      blocks: [
        {
          block: {
            $type: BLOCK_TEXT,
            plaintext: "Hello\nworld!",
            facets: [
              { index: { byteStart: 0, byteEnd: 12 }, features: [{ $type: FEATURE_BOLD }] },
              {
                index: { byteStart: 6, byteEnd: 11 },
                features: [
                  { $type: FEATURE_ITALIC },
                  { $type: FEATURE_LINK, uri: "https://certified.app" },
                ],
              },
              {
                index: { byteStart: 0, byteEnd: 5 },
                features: [{ $type: FEATURE_LINK, uri: "javascript:alert(1)" }],
              },
            ],
          },
        },
      ],
    };

    expect(linearDocumentToTipTap(doc)).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Hello", marks: [{ type: "bold" }] },
            { type: "hardBreak" },
            {
              type: "text",
              text: "world",
              marks: [
                { type: "bold" },
                { type: "italic" },
                { type: "link", attrs: { href: "https://certified.app" } },
              ],
            },
            { type: "text", text: "!", marks: [{ type: "bold" }] },
          ],
        },
      ],
    });
  });

  it("evaluates safeUrl once per facet in O(M log M) instead of O(M^2)", () => {
    const spy = vi.spyOn(safeUrlModule, "safeUrl");
    const doc: LinearDocument = {
      blocks: [
        {
          block: {
            $type: BLOCK_TEXT,
            plaintext: "a".repeat(2_050),
            facets: Array.from({ length: 1_200 }, (_, i) => ({
              index: { byteStart: i, byteEnd: 2_050 - i },
              features: [{ $type: FEATURE_LINK, uri: `https://example.org/${i}` }],
            })),
          },
        },
      ],
    };

    const out = linearDocumentToTipTap(doc);
    expect(spy).toHaveBeenCalledTimes(1_000);
    spy.mockRestore();
    expect(out.content[0]?.content?.length).toBeGreaterThan(0);
  });
});
