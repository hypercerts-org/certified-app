// Icons for actions, such as add, close and search.

import { createIcon } from "./create-icon";

/** Plus — add / create. */
export const Plus = createIcon({
  name: "Plus",
  category: "actions",
  archetype: "stroke",
  tags: ["add", "create", "new"],
  nodes: [["path", { d: "M12 4.5V19.5M4.5 12H19.5" }]],
});

/** Minus — remove / zoom out / divider. */
export const Minus = createIcon({
  name: "Minus",
  category: "actions",
  archetype: "stroke",
  tags: ["remove", "subtract", "collapse"],
  nodes: [["path", { d: "M4.5 12H19.5" }]],
});

/** X — close / dismiss / clear (optically matched to Plus). */
export const X = createIcon({
  name: "X",
  category: "actions",
  archetype: "stroke",
  tags: ["close", "dismiss", "cancel", "clear"],
  nodes: [["path", { d: "M6.25 6.25L17.75 17.75M17.75 6.25L6.25 17.75" }]],
});

/** Check — confirm / selected. */
export const Check = createIcon({
  name: "Check",
  category: "actions",
  archetype: "stroke",
  tags: ["confirm", "done", "selected", "ok"],
  nodes: [["path", { d: "M4.5 12.5L9.5 17.5L19.5 6.5", strokeLinejoin: "round" }]],
});

/** Search — magnifying lens with crisp 1.7px floating handle gap. */
export const Search = createIcon({
  name: "Search",
  category: "actions",
  archetype: "floating",
  tags: ["find", "lookup", "query"],
  nodes: [
    ["circle", { cx: 10.25, cy: 10.25, r: 6.75 }],
    ["path", { d: "M16.75 16.75L21 21" }],
  ],
});

/** SearchX — empty search results. */
export const SearchX = createIcon({
  name: "SearchX",
  category: "actions",
  archetype: "floating",
  tags: ["no-results", "clear-search"],
  nodes: [
    ["circle", { cx: 10.25, cy: 10.25, r: 6.75 }],
    ["path", { d: "M16.75 16.75L21 21" }],
    ["path", { d: "M8 8L12.5 12.5M12.5 8L8 12.5" }],
  ],
});

/** Filter — architectural funnel with clear left-shoulder aperture. */
export const Filter = createIcon({
  name: "Filter",
  category: "actions",
  archetype: "aperture",
  tags: ["funnel", "refine", "facet"],
  nodes: [
    ["path", { d: "M3 4.5H21L14.25 12.5V19.5L9.75 17.25V12.5L6.05 8.1", strokeLinejoin: "round" }],
  ],
});

/** Pencil — edit / rename. */
export const Pencil = createIcon({
  name: "Pencil",
  category: "actions",
  archetype: "stroke",
  tags: ["edit", "modify", "rename"],
  nodes: [
    [
      "path",
      { d: "M16.25 3.75L20.25 7.75L8.25 19.75L3.75 20.25L4.25 15.75Z", strokeLinejoin: "round" },
    ],
    ["path", { d: "M13.75 6.25L17.75 10.25" }],
  ],
});

/** Trash — delete / remove permanently with top-right bin aperture. */
export const Trash = createIcon({
  name: "Trash",
  category: "actions",
  archetype: "aperture",
  tags: ["delete", "remove", "bin"],
  nodes: [
    ["path", { d: "M3.5 6.5H20.5" }],
    ["path", { d: "M8.5 6.5V4.25A1 1 0 0 1 9.5 3.25H14.5A1 1 0 0 1 15.5 4.25V6.5" }],
    ["path", { d: "M18.5 11.25V19.25A1.5 1.5 0 0 1 17 20.75H7A1.5 1.5 0 0 1 5.5 19.25V6.5" }],
    ["path", { d: "M10 10.75V16.75M14 10.75V16.75" }],
  ],
});

/** Copy — duplicate / copy to clipboard with aperture back sheet. */
export const Copy = createIcon({
  name: "Copy",
  category: "actions",
  archetype: "aperture",
  tags: ["clipboard", "duplicate", "clone"],
  nodes: [
    ["rect", { x: 8.5, y: 8.5, width: 12, height: 12, rx: 1.5 }],
    [
      "path",
      {
        d: "M5.5 15.5H4.75A1.25 1.25 0 0 1 3.5 14.25V4.75A1.25 1.25 0 0 1 4.75 3.5H14.25A1.25 1.25 0 0 1 15.5 4.75V5.5",
      },
    ],
  ],
});

/** Share — share record / export link. */
export const Share = createIcon({
  name: "Share",
  category: "actions",
  archetype: "stroke",
  tags: ["export", "publish", "send"],
  nodes: [
    ["path", { d: "M12 14.5V3.75" }],
    ["path", { d: "M7.75 8L12 3.75L16.25 8", strokeLinejoin: "round" }],
    ["path", { d: "M4.5 12.5V18.75A1.5 1.5 0 0 0 6 20.25H18A1.5 1.5 0 0 0 19.5 18.75V12.5" }],
  ],
});

/** Download — save file locally. */
export const Download = createIcon({
  name: "Download",
  category: "actions",
  archetype: "stroke",
  tags: ["save", "export", "import"],
  nodes: [
    ["path", { d: "M12 3.5V15" }],
    ["path", { d: "M7.5 10.5L12 15L16.5 10.5", strokeLinejoin: "round" }],
    ["path", { d: "M4 15.5V19A1.5 1.5 0 0 0 5.5 20.5H18.5A1.5 1.5 0 0 0 20 19V15.5" }],
  ],
});

/** Upload — upload file or media. */
export const Upload = createIcon({
  name: "Upload",
  category: "actions",
  archetype: "stroke",
  tags: ["attach", "import", "publish"],
  nodes: [
    ["path", { d: "M12 15.5V4" }],
    ["path", { d: "M7.5 8.5L12 4L16.5 8.5", strokeLinejoin: "round" }],
    ["path", { d: "M4 15.5V19A1.5 1.5 0 0 0 5.5 20.5H18.5A1.5 1.5 0 0 0 20 19V15.5" }],
  ],
});

/** Send — submit message or comment with clean open nose. */
export const Send = createIcon({
  name: "Send",
  category: "actions",
  archetype: "stroke",
  tags: ["submit", "message", "dispatch"],
  nodes: [
    ["path", { d: "M15.75 8.25L10.5 13.5" }],
    ["path", { d: "M20.5 3.5L14 20.5L10.5 13.5L3.5 10Z", strokeLinejoin: "round" }],
  ],
});

/** Link — diagonal chain link with clean 2.1px interior gap. */
export const Link = createIcon({
  name: "Link",
  category: "actions",
  archetype: "floating",
  tags: ["url", "hyperlink", "connect"],
  nodes: [
    [
      "path",
      {
        d: "M10.25 13.75A4.25 4.25 0 0 0 16.25 13.75L18.75 11.25A4.25 4.25 0 0 0 12.75 5.25L12 6",
      },
    ],
    [
      "path",
      {
        d: "M13.75 10.25A4.25 4.25 0 0 0 7.75 10.25L5.25 12.75A4.25 4.25 0 0 0 11.25 18.75L12 18",
      },
    ],
  ],
});

/** Link2 — horizontal chain link with floating center bar. */
export const Link2 = createIcon({
  name: "Link2",
  category: "actions",
  archetype: "floating",
  tags: ["url", "reference", "permalink"],
  nodes: [
    ["path", { d: "M9.5 7.5H7.25A4.5 4.5 0 0 0 7.25 16.5H9.5" }],
    ["path", { d: "M14.5 7.5H16.75A4.5 4.5 0 0 1 16.75 16.5H14.5" }],
    ["path", { d: "M8.5 12H15.5" }],
  ],
});

/** Unlink — break link / detach record with clear center split and break ticks. */
export const Unlink = createIcon({
  name: "Unlink",
  category: "actions",
  archetype: "floating",
  tags: ["detach", "disconnect", "remove-link"],
  nodes: [
    ["path", { d: "M16.5 13.5L18.75 11.25A4.25 4.25 0 0 0 12.75 5.25L10.5 7.5" }],
    ["path", { d: "M7.5 10.5L5.25 12.75A4.25 4.25 0 0 0 11.25 18.75L13.5 16.5" }],
    ["path", { d: "M4.5 4.5L7 7M17 17L19.5 19.5" }],
  ],
});

/** Bookmark — save for later with right-edge aperture. */
export const Bookmark = createIcon({
  name: "Bookmark",
  category: "actions",
  archetype: "aperture",
  tags: ["save", "favorite", "ribbon"],
  nodes: [
    [
      "path",
      {
        d: "M18.25 12.25V20.5L12 16.5L5.75 20.5V4.75A1.5 1.5 0 0 1 7.25 3.25H16.75A1.5 1.5 0 0 1 18.25 4.75V8.75",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Pin — pin item to top of profile or list. */
export const Pin = createIcon({
  name: "Pin",
  category: "actions",
  archetype: "stroke",
  tags: ["stick", "feature", "anchor"],
  nodes: [
    ["path", { d: "M12 15V21" }],
    [
      "path",
      { d: "M8.5 3.5H15.5L14.75 9.5L18 12.75V15H6V12.75L9.25 9.5Z", strokeLinejoin: "round" },
    ],
  ],
});

/** Archive — archival storage box with lower-left aperture. */
export const Archive = createIcon({
  name: "Archive",
  category: "actions",
  archetype: "aperture",
  tags: ["store", "retire", "box"],
  nodes: [
    ["rect", { x: 2.75, y: 3.75, width: 18.5, height: 4.5, rx: 1 }],
    [
      "path",
      {
        d: "M4.5 12.25V8.25M19.5 8.25V18.75A1.5 1.5 0 0 1 18 20.25H6A1.5 1.5 0 0 1 4.5 18.75V15.75",
      },
    ],
    ["path", { d: "M9.5 12.75H14.5" }],
  ],
});

/** Flag — report / milestone marker with clean bottom-left aperture. */
export const Flag = createIcon({
  name: "Flag",
  category: "actions",
  archetype: "aperture",
  tags: ["report", "milestone", "moderation"],
  nodes: [["path", { d: "M5 21V4.5H18.5L15.75 9.25L18.5 14H8.5", strokeLinejoin: "round" }]],
});

/** Maximize — expand fullscreen / graph canvas with floating diagonal shafts. */
export const Maximize = createIcon({
  name: "Maximize",
  category: "actions",
  archetype: "floating",
  tags: ["expand", "fullscreen", "enlarge"],
  nodes: [
    ["path", { d: "M14.5 4H20V9.5M9.5 20H4V14.5" }],
    ["path", { d: "M18 6L14 10M6 18L10 14" }],
  ],
});

/** Minimize — exit fullscreen / shrink with floating diagonal shafts. */
export const Minimize = createIcon({
  name: "Minimize",
  category: "actions",
  archetype: "floating",
  tags: ["collapse", "shrink", "exit-fullscreen"],
  nodes: [
    ["path", { d: "M19.75 9.75H14.25V4.25M4.25 14.25H9.75V19.75" }],
    ["path", { d: "M16.25 7.75L20.25 3.75M7.75 16.25L3.75 20.25" }],
  ],
});

/** ZoomIn — magnify map / image. */
export const ZoomIn = createIcon({
  name: "ZoomIn",
  category: "actions",
  archetype: "floating",
  tags: ["magnify", "map", "crop"],
  nodes: [
    ["circle", { cx: 10.25, cy: 10.25, r: 6.75 }],
    ["path", { d: "M16.75 16.75L21 21" }],
    ["path", { d: "M10.25 7.5V13M7.5 10.25H13" }],
  ],
});

/** ZoomOut — zoom out map / image. */
export const ZoomOut = createIcon({
  name: "ZoomOut",
  category: "actions",
  archetype: "floating",
  tags: ["reduce", "map", "crop"],
  nodes: [
    ["circle", { cx: 10.25, cy: 10.25, r: 6.75 }],
    ["path", { d: "M16.75 16.75L21 21" }],
    ["path", { d: "M7.5 10.25H13" }],
  ],
});

/** Crop — image cropper frame. */
export const Crop = createIcon({
  name: "Crop",
  category: "actions",
  archetype: "stroke",
  tags: ["trim", "photo", "frame"],
  nodes: [
    ["path", { d: "M6.5 3V16A1.5 1.5 0 0 0 8 17.5H21" }],
    ["path", { d: "M3 6.5H16A1.5 1.5 0 0 1 17.5 8V21" }],
  ],
});

/** Focus — center viewport on node or target. */
export const Focus = createIcon({
  name: "Focus",
  category: "actions",
  archetype: "floating",
  tags: ["center", "target", "graph"],
  nodes: [
    ["path", { d: "M3.5 8V5A1.5 1.5 0 0 1 5 3.5H8" }],
    ["path", { d: "M16 3.5H19A1.5 1.5 0 0 1 20.5 5V8" }],
    ["path", { d: "M20.5 16V19A1.5 1.5 0 0 1 19 20.5H16" }],
    ["path", { d: "M8 20.5H5A1.5 1.5 0 0 1 3.5 19V16" }],
    ["circle", { cx: 12, cy: 12, r: 2.5 }],
  ],
});

/** Scan — fit to frame / inspect bounds. */
export const Scan = createIcon({
  name: "Scan",
  category: "actions",
  archetype: "floating",
  tags: ["fit", "bounds", "frame", "qr"],
  nodes: [
    ["path", { d: "M3.5 8.5V5A1.5 1.5 0 0 1 5 3.5H8.5" }],
    ["path", { d: "M15.5 3.5H19A1.5 1.5 0 0 1 20.5 5V8.5" }],
    ["path", { d: "M20.5 15.5V19A1.5 1.5 0 0 1 19 20.5H15.5" }],
    ["path", { d: "M8.5 20.5H5A1.5 1.5 0 0 1 3.5 19V15.5" }],
  ],
});
