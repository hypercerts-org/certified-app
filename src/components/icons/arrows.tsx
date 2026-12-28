// Arrow and direction icons.

import { createIcon } from "./create-icon";

/** ArrowUp — directional arrow up. */
export const ArrowUp = createIcon({
  name: "ArrowUp",
  category: "arrows",
  archetype: "stroke",
  tags: ["north", "sort", "direction"],
  nodes: [
    ["path", { d: "M12 19.5V5" }],
    ["path", { d: "M6.5 10.5L12 5L17.5 10.5", strokeLinejoin: "round" }],
  ],
});

/** ArrowDown — directional arrow down. */
export const ArrowDown = createIcon({
  name: "ArrowDown",
  category: "arrows",
  archetype: "stroke",
  tags: ["south", "sort", "direction"],
  nodes: [
    ["path", { d: "M12 4.5V19" }],
    ["path", { d: "M6.5 13.5L12 19L17.5 13.5", strokeLinejoin: "round" }],
  ],
});

/** ArrowLeft — back / previous navigation arrow. */
export const ArrowLeft = createIcon({
  name: "ArrowLeft",
  category: "arrows",
  archetype: "stroke",
  tags: ["back", "previous", "west"],
  nodes: [
    ["path", { d: "M19.5 12H5" }],
    ["path", { d: "M10.5 6.5L5 12L10.5 17.5", strokeLinejoin: "round" }],
  ],
});

/** ArrowRight — forward / next navigation arrow. */
export const ArrowRight = createIcon({
  name: "ArrowRight",
  category: "arrows",
  archetype: "stroke",
  tags: ["next", "forward", "east"],
  nodes: [
    ["path", { d: "M4.5 12H19" }],
    ["path", { d: "M13.5 6.5L19 12L13.5 17.5", strokeLinejoin: "round" }],
  ],
});

/** ArrowUpRight — open / external arrow with Certified aperture shaft gap. */
export const ArrowUpRight = createIcon({
  name: "ArrowUpRight",
  category: "arrows",
  archetype: "floating",
  tags: ["external", "open", "link", "outbound"],
  nodes: [
    ["path", { d: "M7.75 6.75H17.25V16.25" }],
    ["path", { d: "M6.75 17.25L14.6 9.4" }],
  ],
});

/** ArrowDownLeft — inbound / return diagonal arrow with aperture shaft gap. */
export const ArrowDownLeft = createIcon({
  name: "ArrowDownLeft",
  category: "arrows",
  archetype: "floating",
  tags: ["inbound", "received", "incoming"],
  nodes: [
    ["path", { d: "M16.25 17.25H6.75V7.75" }],
    ["path", { d: "M17.25 6.75L9.4 14.6" }],
  ],
});

/** ArrowUpDown — sortable column indicator. */
export const ArrowUpDown = createIcon({
  name: "ArrowUpDown",
  category: "arrows",
  archetype: "stroke",
  tags: ["sort", "order", "table"],
  nodes: [
    ["path", { d: "M7.5 19.5V4.75M4.25 8L7.5 4.75L10.75 8", strokeLinejoin: "round" }],
    ["path", { d: "M16.5 4.5V19.25M13.25 16L16.5 19.25L19.75 16", strokeLinejoin: "round" }],
  ],
});

/** ArrowLeftRight — swap / transfer / switch identity (exact 90° twin of ArrowUpDown). */
export const ArrowLeftRight = createIcon({
  name: "ArrowLeftRight",
  category: "arrows",
  archetype: "stroke",
  tags: ["switch", "transfer", "exchange"],
  nodes: [
    ["path", { d: "M4.5 7.5H19.25M16 4.25L19.25 7.5L16 10.75", strokeLinejoin: "round" }],
    ["path", { d: "M19.5 16.5H4.75M8 13.25L4.75 16.5L8 19.75", strokeLinejoin: "round" }],
  ],
});

/** ChevronUp — collapse / fold up. */
export const ChevronUp = createIcon({
  name: "ChevronUp",
  category: "arrows",
  archetype: "stroke",
  tags: ["collapse", "up", "disclosure"],
  nodes: [["path", { d: "M6 15L12 9L18 15", strokeLinejoin: "round" }]],
});

/** ChevronDown — expand / dropdown. */
export const ChevronDown = createIcon({
  name: "ChevronDown",
  category: "arrows",
  archetype: "stroke",
  tags: ["expand", "dropdown", "down"],
  nodes: [["path", { d: "M6 9L12 15L18 9", strokeLinejoin: "round" }]],
});

/** ChevronLeft — previous item / step. */
export const ChevronLeft = createIcon({
  name: "ChevronLeft",
  category: "arrows",
  archetype: "stroke",
  tags: ["previous", "left", "back"],
  nodes: [["path", { d: "M15 6L9 12L15 18", strokeLinejoin: "round" }]],
});

/** ChevronRight — drill in / next item. */
export const ChevronRight = createIcon({
  name: "ChevronRight",
  category: "arrows",
  archetype: "stroke",
  tags: ["next", "right", "forward"],
  nodes: [["path", { d: "M9 6L15 12L9 18", strokeLinejoin: "round" }]],
});

/** ChevronsUpDown — select / account switcher trigger. */
export const ChevronsUpDown = createIcon({
  name: "ChevronsUpDown",
  category: "arrows",
  archetype: "stroke",
  tags: ["select", "switcher", "combobox"],
  nodes: [
    ["path", { d: "M7.5 9L12 4.5L16.5 9", strokeLinejoin: "round" }],
    ["path", { d: "M7.5 15L12 19.5L16.5 15", strokeLinejoin: "round" }],
  ],
});

/** ChevronsLeft — collapse sidebar / jump to start. */
export const ChevronsLeft = createIcon({
  name: "ChevronsLeft",
  category: "arrows",
  archetype: "stroke",
  tags: ["collapse", "first", "rewind"],
  nodes: [
    ["path", { d: "M11.5 6.5L6 12L11.5 17.5", strokeLinejoin: "round" }],
    ["path", { d: "M18 6.5L12.5 12L18 17.5", strokeLinejoin: "round" }],
  ],
});

/** ChevronsRight — expand sidebar / jump to end. */
export const ChevronsRight = createIcon({
  name: "ChevronsRight",
  category: "arrows",
  archetype: "stroke",
  tags: ["expand", "last", "fast-forward"],
  nodes: [
    ["path", { d: "M6 6.5L11.5 12L6 17.5", strokeLinejoin: "round" }],
    ["path", { d: "M12.5 6.5L18 12L12.5 17.5", strokeLinejoin: "round" }],
  ],
});

/** CornerDownRight — nested reply / child record. */
export const CornerDownRight = createIcon({
  name: "CornerDownRight",
  category: "arrows",
  archetype: "stroke",
  tags: ["reply", "nested", "indent"],
  nodes: [
    ["path", { d: "M4.5 4.5V12.5A2 2 0 0 0 6.5 14.5H19" }],
    ["path", { d: "M14.5 10L19 14.5L14.5 19", strokeLinejoin: "round" }],
  ],
});

/** CornerUpLeft — reply back / return up. */
export const CornerUpLeft = createIcon({
  name: "CornerUpLeft",
  category: "arrows",
  archetype: "stroke",
  tags: ["return", "reply", "up"],
  nodes: [
    ["path", { d: "M19.5 19.5V11.5A2 2 0 0 0 17.5 9.5H5" }],
    ["path", { d: "M9.5 5L5 9.5L9.5 14", strokeLinejoin: "round" }],
  ],
});

/** ExternalLink — open external resource with NE-open frame and floating shaft. */
export const ExternalLink = createIcon({
  name: "ExternalLink",
  category: "arrows",
  archetype: "floating",
  tags: ["outbound", "new-tab", "url"],
  nodes: [
    [
      "path",
      {
        d: "M19.75 13.5V18.75A1.5 1.5 0 0 1 18.25 20.25H5.25A1.5 1.5 0 0 1 3.75 18.75V5.75A1.5 1.5 0 0 1 5.25 4.25H10.5",
      },
    ],
    ["path", { d: "M14 4.25H19.75V10" }],
    ["path", { d: "M9.75 14.25L17.1 6.9" }],
  ],
});

/** RotateCcw — reset / undo rotation on exact r=8.5 circle. */
export const RotateCcw = createIcon({
  name: "RotateCcw",
  category: "arrows",
  archetype: "aperture",
  tags: ["reset", "revert", "undo"],
  nodes: [
    ["path", { d: "M3.5 12A8.5 8.5 0 1 0 5.04 7.12" }],
    ["path", { d: "M5.04 3.5V7.12H8.66", strokeLinejoin: "round" }],
  ],
});

/** RotateCw — reload / retry / rotate clockwise on exact r=8.5 circle. */
export const RotateCw = createIcon({
  name: "RotateCw",
  category: "arrows",
  archetype: "aperture",
  tags: ["retry", "reload", "refresh"],
  nodes: [
    ["path", { d: "M20.5 12A8.5 8.5 0 1 1 18.96 7.12" }],
    ["path", { d: "M18.96 3.5V7.12H15.34", strokeLinejoin: "round" }],
  ],
});

/** RefreshCw — true clockwise bidirectional sync on exact r=8.5 circle. */
export const RefreshCw = createIcon({
  name: "RefreshCw",
  category: "arrows",
  archetype: "aperture",
  tags: ["sync", "update", "reload"],
  nodes: [
    ["path", { d: "M3.63 10.52A8.5 8.5 0 0 1 18.96 7.12" }],
    ["path", { d: "M18.96 3.5V7.12H15.34", strokeLinejoin: "round" }],
    ["path", { d: "M20.37 13.48A8.5 8.5 0 0 1 5.04 16.88" }],
    ["path", { d: "M5.04 20.5V16.88H8.66", strokeLinejoin: "round" }],
  ],
});

/** Repeat — repost / cycle. */
export const Repeat = createIcon({
  name: "Repeat",
  category: "arrows",
  archetype: "stroke",
  tags: ["repost", "cycle", "loop", "bluesky"],
  nodes: [
    ["path", { d: "M17 3.75L20.25 7L17 10.25", strokeLinejoin: "round" }],
    ["path", { d: "M3.75 11.5V9A2 2 0 0 1 5.75 7H20" }],
    ["path", { d: "M7 20.25L3.75 17L7 13.75", strokeLinejoin: "round" }],
    ["path", { d: "M20.25 12.5V15A2 2 0 0 1 18.25 17H4" }],
  ],
});
