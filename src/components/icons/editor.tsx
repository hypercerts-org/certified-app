// Icons for the rich text editor's toolbar.

import { createIcon } from "./create-icon";

/** Bold — rich-text bold formatting (single-stroke crossbar). */
export const Bold = createIcon({
  name: "Bold",
  category: "editor",
  archetype: "stroke",
  tags: ["format", "text", "strong"],
  nodes: [
    ["path", { d: "M6.5 4.5H13A3.5 3.5 0 0 1 13 11.5H14A4 4 0 0 1 14 19.5H6.5Z" }],
    ["path", { d: "M6.5 11.5H13.5" }],
  ],
});

/** Italic — rich-text italic formatting with symmetric serifs. */
export const Italic = createIcon({
  name: "Italic",
  category: "editor",
  archetype: "stroke",
  tags: ["format", "text", "emphasis"],
  nodes: [["path", { d: "M10.5 4.5H18.5M5.5 19.5H13.5M14.5 4.5L9.5 19.5" }]],
});

/** Underline — rich-text underline formatting. */
export const Underline = createIcon({
  name: "Underline",
  category: "editor",
  archetype: "stroke",
  tags: ["format", "text"],
  nodes: [
    ["path", { d: "M7 4.25V10.75A5 5 0 0 0 17 10.75V4.25" }],
    ["path", { d: "M5.5 19.75H18.5" }],
  ],
});

/** Strikethrough — symmetric S with clean 2.5px clearance above and below crossbar. */
export const Strikethrough = createIcon({
  name: "Strikethrough",
  category: "editor",
  archetype: "stroke",
  tags: ["format", "text", "delete"],
  nodes: [
    ["path", { d: "M4 12H20" }],
    [
      "path",
      {
        d: "M16.25 7.25C16.25 5.25 14.35 4.25 12 4.25C9.65 4.25 7.75 5.35 7.75 7.25C7.75 8.2 8.2 8.95 9.15 9.5",
      },
    ],
    [
      "path",
      {
        d: "M14.85 14.5C15.8 15.05 16.25 15.8 16.25 16.75C16.25 18.65 14.35 19.75 12 19.75C9.65 19.75 7.75 18.75 7.75 16.75",
      },
    ],
  ],
});

/** Heading1 — H1 block heading (numeral locked to x∈[15.25,20.25], y∈[8.5,18.5]). */
export const Heading1 = createIcon({
  name: "Heading1",
  category: "editor",
  archetype: "stroke",
  tags: ["h1", "title", "rich-text"],
  nodes: [
    ["path", { d: "M3.75 5.5V18.5M11.75 5.5V18.5M3.75 12H11.75" }],
    ["path", { d: "M15.75 10.5L18.25 8.5V18.5", strokeLinejoin: "round" }],
  ],
});

/** Heading2 — H2 block heading (numeral locked to x∈[15.25,20.25], y∈[8.5,18.5]). */
export const Heading2 = createIcon({
  name: "Heading2",
  category: "editor",
  archetype: "stroke",
  tags: ["h2", "subtitle", "rich-text"],
  nodes: [
    ["path", { d: "M3.75 5.5V18.5M11.75 5.5V18.5M3.75 12H11.75" }],
    [
      "path",
      {
        d: "M15.25 11A2.5 2.5 0 0 1 20.25 11C20.25 13.75 15.25 15.5 15.25 18.5H20.5",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Heading3 — H3 block heading (trig-computed bowls locked to y∈[8.5,18.5]). */
export const Heading3 = createIcon({
  name: "Heading3",
  category: "editor",
  archetype: "stroke",
  tags: ["h3", "section", "rich-text"],
  nodes: [
    ["path", { d: "M3.75 5.5V18.5M11.75 5.5V18.5M3.75 12H11.75" }],
    [
      "path",
      {
        d: "M15.65 9.51A2.38 2.38 0 1 1 17.6 13.25H17M17.6 13.25A2.63 2.63 0 1 1 15.33 17.19",
      },
    ],
  ],
});

/** ListOrdered — numbered list formatting (clean 1/2 numerals with ≥2.75px clearance). */
export const ListOrdered = createIcon({
  name: "ListOrdered",
  category: "editor",
  archetype: "stroke",
  tags: ["numbered", "ordered", "rich-text"],
  nodes: [
    ["path", { d: "M10.5 6H20.5M10.5 12H20.5M10.5 18H20.5" }],
    ["path", { d: "M4 5.5L5.75 4.25V9.75", strokeLinejoin: "round" }],
    [
      "path",
      {
        d: "M3.75 16A1.65 1.65 0 0 1 7 16C7 17.6 3.75 18.4 3.75 19.75H7.25",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Quote — blockquote / citation. */
export const Quote = createIcon({
  name: "Quote",
  category: "editor",
  archetype: "stroke",
  tags: ["blockquote", "citation", "excerpt"],
  nodes: [
    [
      "path",
      {
        d: "M10 12H4.5A1 1 0 0 1 3.5 11V6.5A1 1 0 0 1 4.5 5.5H9A1 1 0 0 1 10 6.5V13C10 16.25 8 18.25 5 19",
        strokeLinejoin: "round",
      },
    ],
    [
      "path",
      {
        d: "M20.5 12H15A1 1 0 0 1 14 11V6.5A1 1 0 0 1 15 5.5H19.5A1 1 0 0 1 20.5 6.5V13C20.5 16.25 18.5 18.25 15.5 19",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Code — inline code / schema / lexicon. */
export const Code = createIcon({
  name: "Code",
  category: "editor",
  archetype: "stroke",
  tags: ["lexicon", "json", "developer", "markup"],
  nodes: [
    ["path", { d: "M8 7L3 12L8 17", strokeLinejoin: "round" }],
    ["path", { d: "M16 7L21 12L16 17", strokeLinejoin: "round" }],
    ["path", { d: "M13.5 5L10.5 19" }],
  ],
});

/** Terminal — CLI / developer tools. */
export const Terminal = createIcon({
  name: "Terminal",
  category: "editor",
  archetype: "stroke",
  tags: ["cli", "console", "command"],
  nodes: [
    ["path", { d: "M4.5 7L10 12L4.5 17", strokeLinejoin: "round" }],
    ["path", { d: "M12 17H20" }],
  ],
});

/** Database — PDS repository / data store with continuous walls and canonical SW aperture. */
export const Database = createIcon({
  name: "Database",
  category: "editor",
  archetype: "aperture",
  tags: ["pds", "repo", "storage", "atproto"],
  nodes: [
    ["ellipse", { cx: 12, cy: 6, rx: 7.5, ry: 2.75 }],
    ["path", { d: "M4.5 6V17.75M19.5 6V18A7.5 2.75 0 0 1 7.75 20.25" }],
    ["path", { d: "M19.5 12A7.5 2.75 0 0 1 4.5 12" }],
  ],
});

/** Layers — stacked record layers / protocol stack with uniform 4.5px pitch. */
export const Layers = createIcon({
  name: "Layers",
  category: "editor",
  archetype: "stroke",
  tags: ["stack", "records", "protocol", "spaces"],
  nodes: [
    ["path", { d: "M12 3L20.5 7.5L12 12L3.5 7.5Z", strokeLinejoin: "round" }],
    ["path", { d: "M3.5 12L12 16.5L20.5 12", strokeLinejoin: "round" }],
    ["path", { d: "M3.5 16.5L12 21L20.5 16.5", strokeLinejoin: "round" }],
  ],
});

/** Columns — multi-column table or split layout on [3.25, 20.75] square keyline. */
export const Columns = createIcon({
  name: "Columns",
  category: "editor",
  archetype: "aperture",
  tags: ["split", "table", "layout"],
  nodes: [
    [
      "path",
      {
        d: "M3.25 10.25V4.75A1.5 1.5 0 0 1 4.75 3.25H19.25A1.5 1.5 0 0 1 20.75 4.75V19.25A1.5 1.5 0 0 1 19.25 20.75H4.75A1.5 1.5 0 0 1 3.25 19.25V13.75",
      },
    ],
    ["path", { d: "M12 3.25V20.75" }],
  ],
});

/** LayoutList — list view switcher with NE aperture on top tile and aligned text pairs. */
export const LayoutList = createIcon({
  name: "LayoutList",
  category: "editor",
  archetype: "aperture",
  tags: ["rows", "view", "table"],
  nodes: [
    [
      "path",
      {
        d: "M9.25 7V9A1 1 0 0 1 8.25 10H4.25A1 1 0 0 1 3.25 9V5A1 1 0 0 1 4.25 4H6.25",
      },
    ],
    ["rect", { x: 3.25, y: 14, width: 6, height: 6, rx: 1 }],
    ["path", { d: "M12.5 5.25H20.75M12.5 8.75H18M12.5 15.25H20.75M12.5 18.75H18" }],
  ],
});

/** MoreHorizontal — overflow menu trigger (horizontal). */
export const MoreHorizontal = createIcon({
  name: "MoreHorizontal",
  category: "editor",
  archetype: "stroke",
  tags: ["ellipsis", "more", "actions", "menu"],
  nodes: [
    ["circle", { cx: 5.5, cy: 12, r: 1.25, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 12, cy: 12, r: 1.25, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 18.5, cy: 12, r: 1.25, fill: "currentColor", stroke: "none" }],
  ],
});

/** MoreVertical — overflow menu trigger (vertical). */
export const MoreVertical = createIcon({
  name: "MoreVertical",
  category: "editor",
  archetype: "stroke",
  tags: ["ellipsis", "more", "kebab", "menu"],
  nodes: [
    ["circle", { cx: 12, cy: 5.5, r: 1.25, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 12, cy: 12, r: 1.25, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 12, cy: 18.5, r: 1.25, fill: "currentColor", stroke: "none" }],
  ],
});

/** GripVertical — drag handle for reorderable rows. */
export const GripVertical = createIcon({
  name: "GripVertical",
  category: "editor",
  archetype: "stroke",
  tags: ["drag", "reorder", "handle"],
  nodes: [
    ["circle", { cx: 9, cy: 6.5, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 15, cy: 6.5, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 9, cy: 12, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 15, cy: 12, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 9, cy: 17.5, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 15, cy: 17.5, r: 1.15, fill: "currentColor", stroke: "none" }],
  ],
});

/** Undo — undo editor change (centered on x∈[4,20], y∈[5,19]). */
export const Undo = createIcon({
  name: "Undo",
  category: "editor",
  archetype: "stroke",
  tags: ["revert", "back", "rich-text"],
  nodes: [
    ["path", { d: "M8 5L4 9L8 13", strokeLinejoin: "round" }],
    ["path", { d: "M4.5 9H15A5 5 0 0 1 15 19H11" }],
  ],
});

/** Redo — redo editor change (centered on x∈[4,20], y∈[5,19]). */
export const Redo = createIcon({
  name: "Redo",
  category: "editor",
  archetype: "stroke",
  tags: ["repeat", "forward", "rich-text"],
  nodes: [
    ["path", { d: "M16 5L20 9L16 13", strokeLinejoin: "round" }],
    ["path", { d: "M19.5 9H9A5 5 0 0 0 9 19H13" }],
  ],
});
