// Icons for images, files and maps.

import { createIcon } from "./create-icon";

/** Image — cover photo / picture frame on [3.25, 20.75] square keyline with NE aperture. */
export const Image = createIcon({
  name: "Image",
  category: "media",
  archetype: "aperture",
  tags: ["photo", "picture", "cover", "media"],
  nodes: [
    [
      "path",
      {
        d: "M20.75 7.5V19.25A1.5 1.5 0 0 1 19.25 20.75H4.75A1.5 1.5 0 0 1 3.25 19.25V4.75A1.5 1.5 0 0 1 4.75 3.25H16.75",
      },
    ],
    ["circle", { cx: 8.5, cy: 8.5, r: 1.5 }],
    ["path", { d: "M20.75 16.25L15.75 11.25L6.5 20.75", strokeLinejoin: "round" }],
  ],
});

/** File — plain document with folded NE corner and left-edge aperture. */
export const File = createIcon({
  name: "File",
  category: "media",
  archetype: "aperture",
  tags: ["document", "sheet", "page"],
  nodes: [
    [
      "path",
      {
        d: "M4.5 10.5V4.5A1.5 1.5 0 0 1 6 3H14L19.5 8.5V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V14.25",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M14 3V8.5H19.5", strokeLinejoin: "round" }],
  ],
});

/** FileText — report / text document with left-edge aperture. */
export const FileText = createIcon({
  name: "FileText",
  category: "media",
  archetype: "aperture",
  tags: ["report", "document", "article", "pdf"],
  nodes: [
    [
      "path",
      {
        d: "M4.5 10.5V4.5A1.5 1.5 0 0 1 6 3H14L19.5 8.5V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V14.25",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M14 3V8.5H19.5", strokeLinejoin: "round" }],
    ["path", { d: "M8.25 13H15.75M8.25 16.5H13.25" }],
  ],
});

/** FilePlus — create new document / attach report. */
export const FilePlus = createIcon({
  name: "FilePlus",
  category: "media",
  archetype: "aperture",
  tags: ["new-document", "add-report"],
  nodes: [
    [
      "path",
      {
        d: "M4.5 10.5V4.5A1.5 1.5 0 0 1 6 3H14L19.5 8.5V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V14.25",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M14 3V8.5H19.5", strokeLinejoin: "round" }],
    ["path", { d: "M12 12V17.5M9.25 14.75H14.75" }],
  ],
});

/** FileCheck — audited / verified report with NE aperture checkmark. */
export const FileCheck = createIcon({
  name: "FileCheck",
  category: "media",
  archetype: "trust-ne",
  tags: ["audit", "verified-report", "signed"],
  nodes: [
    [
      "path",
      {
        d: "M19.5 10.5V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V4.5A1.5 1.5 0 0 1 6 3H14.5",
      },
    ],
    ["path", { d: "M9.5 9.25L11.75 11.5L19.75 3.5", strokeLinejoin: "round" }],
    ["path", { d: "M8.25 16.5H15.75" }],
  ],
});

/** FolderPlus — create new project or folder. */
export const FolderPlus = createIcon({
  name: "FolderPlus",
  category: "media",
  archetype: "aperture",
  tags: ["new-project", "new-folder"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 9.9V6.25A1.5 1.5 0 0 1 4.25 4.75H9.1L11.1 7H19.75A1.5 1.5 0 0 1 21.25 8.5V17.75A1.5 1.5 0 0 1 19.75 19.25H4.25A1.5 1.5 0 0 1 2.75 17.75V13.8",
      },
    ],
    ["path", { d: "M12 10.5V16M9.25 13.25H14.75" }],
  ],
});

/** Map — folded cartographic map with centered left-edge aperture. */
export const MapIcon = createIcon({
  name: "Map",
  category: "media",
  archetype: "aperture",
  tags: ["geography", "terrain", "cartography", "atlas"],
  nodes: [
    [
      "path",
      {
        d: "M3 11.25V5.75L9 3.5L15 6L21 3.75V18.25L15 20.5L9 18L3 20.25V14.75",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M9 3.5V18M15 6V20.5" }],
  ],
});

/** Satellite — earth observation / satellite imagery toggle with clean floating solar wings. */
export const Satellite = createIcon({
  name: "Satellite",
  category: "media",
  archetype: "floating",
  tags: ["imagery", "earth", "remote-sensing", "map"],
  nodes: [
    ["path", { d: "M12.5 7.5L16.5 11.5L13 15L9 11Z", strokeLinejoin: "round" }],
    ["path", { d: "M7.25 3.5L10.5 6.75L7.5 9.75L4.25 6.5Z", strokeLinejoin: "round" }],
    ["path", { d: "M16.5 14.25L19.75 17.5L16.75 20.5L13.5 17.25Z", strokeLinejoin: "round" }],
    ["path", { d: "M10.5 13.5L8.25 15.75" }],
    ["path", { d: "M9.5 19.75A5.25 5.25 0 0 1 4.25 14.5" }],
  ],
});

/** AudioLines — audio recording / field voice note. */
export const AudioLines = createIcon({
  name: "AudioLines",
  category: "media",
  archetype: "stroke",
  tags: ["audio", "recording", "sound", "waveform"],
  nodes: [["path", { d: "M3 10.5V13.5M7.5 6.5V17.5M12 3.5V20.5M16.5 7.5V16.5M21 10.5V13.5" }]],
});

/** Video — video attachment / playback camera. */
export const Video = createIcon({
  name: "Video",
  category: "media",
  archetype: "aperture",
  tags: ["film", "clip", "embed", "media"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 10.25V7A1.5 1.5 0 0 1 4.25 5.5H14A1.5 1.5 0 0 1 15.5 7V17A1.5 1.5 0 0 1 14 18.5H4.25A1.5 1.5 0 0 1 2.75 17V13.75",
      },
    ],
    ["path", { d: "M15.5 10.25L21.25 7V17L15.5 13.75", strokeLinejoin: "round" }],
  ],
});

/** Camera — take or upload cover photo. */
export const Camera = createIcon({
  name: "Camera",
  category: "media",
  archetype: "aperture",
  tags: ["photo", "capture", "avatar"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 11.25V9A1.5 1.5 0 0 1 4.25 7.5H7.25L9 5H15L16.75 7.5H19.75A1.5 1.5 0 0 1 21.25 9V18A1.5 1.5 0 0 1 19.75 19.5H4.25A1.5 1.5 0 0 1 2.75 18V14.75",
        strokeLinejoin: "round",
      },
    ],
    ["circle", { cx: 12, cy: 13.25, r: 3.25 }],
  ],
});

/** Calendar — work date range / schedule with centered lower-left aperture. */
export const Calendar = createIcon({
  name: "Calendar",
  category: "media",
  archetype: "aperture",
  tags: ["date", "schedule", "timeframe"],
  nodes: [
    [
      "path",
      {
        d: "M3.25 12.5V6.5A1.5 1.5 0 0 1 4.75 5H19.25A1.5 1.5 0 0 1 20.75 6.5V19A1.5 1.5 0 0 1 19.25 20.5H4.75A1.5 1.5 0 0 1 3.25 19V16",
      },
    ],
    ["path", { d: "M7.75 2.75V6.5M16.25 2.75V6.5M3.25 9.5H20.75" }],
  ],
});

/** CalendarClock — work timeframe / expiry / scheduled window. */
export const CalendarClock = createIcon({
  name: "CalendarClock",
  category: "media",
  archetype: "aperture",
  tags: ["timeframe", "duration", "deadline", "schedule"],
  nodes: [
    [
      "path",
      {
        d: "M20.25 10.25V6.5A1.5 1.5 0 0 0 18.75 5H4.75A1.5 1.5 0 0 0 3.25 6.5V18.5A1.5 1.5 0 0 0 4.75 20H9.5",
      },
    ],
    ["path", { d: "M7.5 2.75V6.25M16 2.75V6.25M3.25 9.5H20.25" }],
    ["circle", { cx: 16.5, cy: 16.25, r: 4.75 }],
    ["path", { d: "M16.5 14V16.5L18.25 17.5", strokeLinejoin: "round" }],
  ],
});

/** Clock — timestamp / duration with SW C-cut dial. */
export const Clock = createIcon({
  name: "Clock",
  category: "media",
  archetype: "aperture",
  tags: ["time", "timestamp", "duration"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M12 6.75V12L15.75 13.75", strokeLinejoin: "round" }],
  ],
});

/** Sun — light mode theme toggle. */
export const Sun = createIcon({
  name: "Sun",
  category: "media",
  archetype: "stroke",
  tags: ["light-mode", "theme", "day"],
  nodes: [
    ["circle", { cx: 12, cy: 12, r: 4.25 }],
    [
      "path",
      {
        d: "M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.05 7.05M16.95 16.95L18.7 18.7M18.7 5.3L16.95 7.05M7.05 16.95L5.3 18.7",
      },
    ],
  ],
});

/** Moon — dark mode theme toggle. */
export const Moon = createIcon({
  name: "Moon",
  category: "media",
  archetype: "stroke",
  tags: ["dark-mode", "theme", "night"],
  nodes: [
    [
      "path",
      {
        d: "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5A9 9 0 1 0 20.5 14.5Z",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Monitor — system / desktop view with centered left-edge aperture. */
export const Monitor = createIcon({
  name: "Monitor",
  category: "media",
  archetype: "aperture",
  tags: ["desktop", "screen", "system-theme"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 8.5V5.5A1.5 1.5 0 0 1 4.25 4H19.75A1.5 1.5 0 0 1 21.25 5.5V15A1.5 1.5 0 0 1 19.75 16.5H4.25A1.5 1.5 0 0 1 2.75 15V12",
      },
    ],
    ["path", { d: "M12 16.5V20.25M8 20.25H16" }],
  ],
});

/** Smartphone — mobile device view. */
export const Smartphone = createIcon({
  name: "Smartphone",
  category: "media",
  archetype: "aperture",
  tags: ["mobile", "phone", "device"],
  nodes: [
    [
      "path",
      {
        d: "M6.5 10.5V4.5A1.5 1.5 0 0 1 8 3H16A1.5 1.5 0 0 1 17.5 4.5V19.5A1.5 1.5 0 0 1 16 21H8A1.5 1.5 0 0 1 6.5 19.5V14.25",
      },
    ],
    ["path", { d: "M10.5 17.75H13.5" }],
  ],
});
