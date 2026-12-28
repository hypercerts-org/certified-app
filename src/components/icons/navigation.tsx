// Icons for the app's sections, such as Overview, Projects and Explore.

import { createIcon } from "./create-icon";

/** Workspace overview — asymmetric 4-tile dossier with NE aperture on primary tile. */
export const Overview = createIcon({
  name: "Overview",
  category: "navigation",
  archetype: "aperture",
  tags: ["dashboard", "workspace", "layout", "summary"],
  nodes: [
    [
      "path",
      {
        d: "M10.5 6.4V12A1.25 1.25 0 0 1 9.25 13.25H4.25A1.25 1.25 0 0 1 3 12V4.5A1.25 1.25 0 0 1 4.25 3.25H7.35",
      },
    ],
    ["rect", { x: 13.5, y: 3.25, width: 7.5, height: 4.75, rx: 1.25 }],
    ["rect", { x: 3, y: 16, width: 7.5, height: 4.75, rx: 1.25 }],
    ["rect", { x: 13.5, y: 10.75, width: 7.5, height: 10, rx: 1.25 }],
  ],
});

/** Projects — archival dossier folder with left-edge aperture and index line. */
export const Projects = createIcon({
  name: "Projects",
  category: "navigation",
  archetype: "aperture",
  tags: ["folder", "work", "dossier", "portfolio"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 9.9V6.25A1.5 1.5 0 0 1 4.25 4.75H9.1L11.1 7H19.75A1.5 1.5 0 0 1 21.25 8.5V17.75A1.5 1.5 0 0 1 19.75 19.25H4.25A1.5 1.5 0 0 1 2.75 17.75V13.8",
      },
    ],
    ["path", { d: "M6.5 14H14.5" }],
  ],
});

/** Clean closed/aperture folder without interior index mark. */
export const Folder = createIcon({
  name: "Folder",
  category: "navigation",
  archetype: "aperture",
  tags: ["directory", "collection", "group"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 9.9V6.25A1.5 1.5 0 0 1 4.25 4.75H9.1L11.1 7H19.75A1.5 1.5 0 0 1 21.25 8.5V17.75A1.5 1.5 0 0 1 19.75 19.25H4.25A1.5 1.5 0 0 1 2.75 17.75V13.8",
      },
    ],
  ],
});

/** Open folder — angled front flap with clean left-edge aperture in back wall. */
export const FolderOpen = createIcon({
  name: "FolderOpen",
  category: "navigation",
  archetype: "aperture",
  tags: ["directory", "workspace", "open"],
  nodes: [
    [
      "path",
      {
        d: "M3 10.5V6.25A1.5 1.5 0 0 1 4.5 4.75H9L11 7H18.5A1.5 1.5 0 0 1 20 8.5V11",
      },
    ],
    [
      "path",
      {
        d: "M3 19.25L5.25 11H21.25L19.1 18.25A1.5 1.5 0 0 1 17.65 19.25H3Z",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Explore — cartographic compass with SW C-cut dial and center pivot dot. */
export const Explore = createIcon({
  name: "Explore",
  category: "navigation",
  archetype: "aperture",
  tags: ["compass", "discover", "network", "browse"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M15.75 8.25L13.65 13.65L8.25 15.75L10.35 10.35Z", strokeLinejoin: "round" }],
    ["circle", { cx: 12, cy: 12, r: 0.95, fill: "currentColor", stroke: "none" }],
  ],
});

/** Graph — 3-node trust constellation with floating aperture edges. */
export const Graph = createIcon({
  name: "Graph",
  category: "navigation",
  archetype: "floating",
  tags: ["network", "trust", "nodes", "connections"],
  nodes: [
    ["path", { d: "M9.9 9.5L7.85 13.5M14.1 9.5L16.15 13.5M10.1 17.5H13.9" }],
    ["circle", { cx: 12, cy: 5.5, r: 2.8 }],
    ["circle", { cx: 5.75, cy: 17.5, r: 2.65 }],
    ["circle", { cx: 18.25, cy: 17.5, r: 2.65 }],
  ],
});

/** Apps — connected ecosystem grid with NE-aperture circular portal. */
export const Apps = createIcon({
  name: "Apps",
  category: "navigation",
  archetype: "aperture",
  tags: ["grid", "ecosystem", "integrations", "extensions"],
  nodes: [
    ["rect", { x: 3.25, y: 3.25, width: 7, height: 7, rx: 1.25 }],
    ["rect", { x: 3.25, y: 13.75, width: 7, height: 7, rx: 1.25 }],
    ["rect", { x: 13.75, y: 13.75, width: 7, height: 7, rx: 1.25 }],
    ["path", { d: "M20.63 7.66A3.5 3.5 0 1 1 18.16 3.37" }],
  ],
});

/** Feed — editorial broadsheet with right-margin aperture. */
export const Feed = createIcon({
  name: "Feed",
  category: "navigation",
  archetype: "aperture",
  tags: ["newspaper", "stream", "following", "updates"],
  nodes: [
    [
      "path",
      {
        d: "M20.75 11.8V4.75A1.25 1.25 0 0 0 19.5 3.5H7.75A1.25 1.25 0 0 0 6.5 4.75V18.5A1.75 1.75 0 0 1 4.75 20.25H19.25A1.5 1.5 0 0 0 20.75 18.75V15.5",
      },
    ],
    ["path", { d: "M4.75 20.25A1.5 1.5 0 0 1 3.25 18.75V9A1 1 0 0 1 4.25 8H6.5" }],
    ["rect", { x: 9.75, y: 6.75, width: 7.75, height: 4.25, rx: 0.75 }],
    ["path", { d: "M9.75 14H17.5M9.75 16.85H14.5" }],
  ],
});

/** Settings — symmetric 6-tooth architectural gear with NE C-aperture hub. */
export const Settings = createIcon({
  name: "Settings",
  category: "navigation",
  archetype: "aperture",
  tags: ["preferences", "gear", "config", "account"],
  nodes: [
    [
      "path",
      {
        d: "M10.05 5.43L10.17 2.98L13.83 2.98L13.95 5.43L16.72 7.03L18.89 5.9L20.72 9.08L18.66 10.4L18.66 13.6L20.72 14.92L18.89 18.1L16.72 16.97L13.95 18.57L13.83 21.02L10.17 21.02L10.05 18.57L7.28 16.97L5.11 18.1L3.28 14.92L5.34 13.6L5.34 10.4L3.28 9.08L5.11 5.9L7.28 7.03Z",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M14.77 13.01A2.95 2.95 0 1 1 13.25 9.33" }],
  ],
});

/** Home — architectural roof and house frame with left-wall aperture. */
export const Home = createIcon({
  name: "Home",
  category: "navigation",
  archetype: "aperture",
  tags: ["start", "main", "landing"],
  nodes: [
    ["path", { d: "M3 10.5L12 3.25L21 10.5", strokeLinejoin: "round" }],
    [
      "path",
      { d: "M5.25 13V19.25A1.25 1.25 0 0 0 6.5 20.5H17.5A1.25 1.25 0 0 0 18.75 19.25V8.75" },
    ],
    ["path", { d: "M9.75 20.5V14.5H14.25V20.5" }],
  ],
});

/** History — counter-clockwise timeline arc with clock hands. */
export const History = createIcon({
  name: "History",
  category: "navigation",
  archetype: "aperture",
  tags: ["audit", "log", "activity", "recent", "past"],
  nodes: [
    ["path", { d: "M3.25 12A8.75 8.75 0 1 0 5.9 5.75L3.6 7.9" }],
    ["path", { d: "M3.25 4.25V8.25H7.25", strokeLinejoin: "round" }],
    ["path", { d: "M12 7.25V12L15.25 13.75", strokeLinejoin: "round" }],
  ],
});

/** Menu — three clean horizontal navigation bars. */
export const Menu = createIcon({
  name: "Menu",
  category: "navigation",
  archetype: "stroke",
  tags: ["hamburger", "drawer", "nav"],
  nodes: [["path", { d: "M3.5 6.5H20.5M3.5 12H20.5M3.5 17.5H20.5" }]],
});

/** PanelLeft — app shell with left sidebar rail and right-edge aperture. */
export const PanelLeft = createIcon({
  name: "PanelLeft",
  category: "navigation",
  archetype: "aperture",
  tags: ["sidebar", "drawer", "layout"],
  nodes: [
    [
      "path",
      {
        d: "M21 10.5V4.75A1.5 1.5 0 0 0 19.5 3.25H4.5A1.5 1.5 0 0 0 3 4.75V19.25A1.5 1.5 0 0 0 4.5 20.75H19.5A1.5 1.5 0 0 0 21 19.25V14",
      },
    ],
    ["path", { d: "M9 3.25V20.75" }],
  ],
});

/** PanelRight — app shell with right inspector rail and left-edge aperture. */
export const PanelRight = createIcon({
  name: "PanelRight",
  category: "navigation",
  archetype: "aperture",
  tags: ["inspector", "drawer", "layout"],
  nodes: [
    [
      "path",
      {
        d: "M3 10.5V4.75A1.5 1.5 0 0 1 4.5 3.25H19.5A1.5 1.5 0 0 1 21 4.75V19.25A1.5 1.5 0 0 1 19.5 20.75H4.5A1.5 1.5 0 0 1 3 19.25V14",
      },
    ],
    ["path", { d: "M15 3.25V20.75" }],
  ],
});

/** SlidersHorizontal — horizontal tuning sliders with clean floating track gaps. */
export const SlidersHorizontal = createIcon({
  name: "SlidersHorizontal",
  category: "navigation",
  archetype: "floating",
  tags: ["controls", "filter", "adjust", "settings"],
  nodes: [
    ["path", { d: "M3 6.5H6.1M12.9 6.5H21M3 12H11.85M18.65 12H21M3 17.5H7.6M14.4 17.5H21" }],
    ["circle", { cx: 9.5, cy: 6.5, r: 1.9 }],
    ["circle", { cx: 15.25, cy: 12, r: 1.9 }],
    ["circle", { cx: 11, cy: 17.5, r: 1.9 }],
  ],
});

/** LayoutGrid — uniform 2x2 grid view switcher (with NE aperture on top-right tile). */
export const LayoutGrid = createIcon({
  name: "LayoutGrid",
  category: "navigation",
  archetype: "aperture",
  tags: ["cards", "tiles", "view"],
  nodes: [
    ["rect", { x: 3.25, y: 3.25, width: 7, height: 7, rx: 1.25 }],
    [
      "path",
      {
        d: "M20.75 6.8V9A1.25 1.25 0 0 1 19.5 10.25H15A1.25 1.25 0 0 1 13.75 9V4.5A1.25 1.25 0 0 1 15 3.25H17.2",
      },
    ],
    ["rect", { x: 3.25, y: 13.75, width: 7, height: 7, rx: 1.25 }],
    ["rect", { x: 13.75, y: 13.75, width: 7, height: 7, rx: 1.25 }],
  ],
});

/** LogIn — enter account / sign in. */
export const LogIn = createIcon({
  name: "LogIn",
  category: "navigation",
  archetype: "stroke",
  tags: ["signin", "auth", "enter"],
  nodes: [
    ["path", { d: "M14.5 3.5H19.25A1.5 1.5 0 0 1 20.75 5V19A1.5 1.5 0 0 1 19.25 20.5H14.5" }],
    ["path", { d: "M10.5 7.5L15 12L10.5 16.5", strokeLinejoin: "round" }],
    ["path", { d: "M3 12H14.5" }],
  ],
});

/** LogOut — leave account / sign out. */
export const LogOut = createIcon({
  name: "LogOut",
  category: "navigation",
  archetype: "stroke",
  tags: ["signout", "auth", "exit"],
  nodes: [
    ["path", { d: "M9.5 3.5H4.75A1.5 1.5 0 0 0 3.25 5V19A1.5 1.5 0 0 0 4.75 20.5H9.5" }],
    ["path", { d: "M16 7.5L20.5 12L16 16.5", strokeLinejoin: "round" }],
    ["path", { d: "M9 12H20" }],
  ],
});
