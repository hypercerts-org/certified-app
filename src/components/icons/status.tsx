// Icons for states, such as info, warning, success and failure.

import { createIcon } from "./create-icon";

/** Info — information badge with SW C-cut ring. */
export const Info = createIcon({
  name: "Info",
  category: "status",
  archetype: "aperture",
  tags: ["about", "details", "tooltip", "attribution"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M12 11.25V16.5" }],
    ["circle", { cx: 12, cy: 8, r: 1.05, fill: "currentColor", stroke: "none" }],
  ],
});

/** CircleHelp — help / FAQ trigger with SW C-cut ring. */
export const CircleHelp = createIcon({
  name: "CircleHelp",
  category: "status",
  archetype: "aperture",
  tags: ["help", "question", "faq", "docs"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M9.5 9.25A2.5 2.5 0 1 1 13.75 11.1C12.75 11.8 12 12.4 12 13.75" }],
    ["circle", { cx: 12, cy: 16.75, r: 1.05, fill: "currentColor", stroke: "none" }],
  ],
});

/** AlertCircle — error / attention notice with SW C-cut ring. */
export const AlertCircle = createIcon({
  name: "AlertCircle",
  category: "status",
  archetype: "aperture",
  tags: ["error", "warning", "alert", "notice"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M12 7.5V13" }],
    ["circle", { cx: 12, cy: 16.25, r: 1.05, fill: "currentColor", stroke: "none" }],
  ],
});

/** AlertTriangle — caution / destructive action warning. */
export const AlertTriangle = createIcon({
  name: "AlertTriangle",
  category: "status",
  archetype: "aperture",
  tags: ["warning", "danger", "caution"],
  nodes: [
    [
      "path",
      {
        d: "M7.5 19.75H4.4A1.4 1.4 0 0 1 3.2 17.65L10.8 4.45A1.4 1.4 0 0 1 13.2 4.45L20.8 17.65A1.4 1.4 0 0 1 19.6 19.75H11",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M12 9V13.25" }],
    ["circle", { cx: 12, cy: 16.25, r: 1, fill: "currentColor", stroke: "none" }],
  ],
});

/** CheckCircle — verified / succeeded with symmetric NE aperture checkmark. */
export const CheckCircle = createIcon({
  name: "CheckCircle",
  category: "status",
  archetype: "trust-ne",
  tags: ["success", "complete", "verified", "done"],
  nodes: [
    ["path", { d: "M21.08 10.23A9.25 9.25 0 1 1 16.15 3.75" }],
    ["path", { d: "M8.75 12L11.25 14.5L20.5 5.25", strokeLinejoin: "round" }],
  ],
});

/** XCircle — failed / rejected with SW C-cut ring. */
export const XCircle = createIcon({
  name: "XCircle",
  category: "status",
  archetype: "aperture",
  tags: ["error", "rejected", "failed", "cancel"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M9 9L15 15M15 9L9 15" }],
  ],
});

/** CheckSquare — completed task / checklist record with NE aperture checkmark. */
export const CheckSquare = createIcon({
  name: "CheckSquare",
  category: "status",
  archetype: "trust-ne",
  tags: ["done", "task", "checkbox", "activity"],
  nodes: [
    [
      "path",
      {
        d: "M20.25 11.25V18.75A1.5 1.5 0 0 1 18.75 20.25H5.25A1.5 1.5 0 0 1 3.75 18.75V5.25A1.5 1.5 0 0 1 5.25 3.75H15.25",
      },
    ],
    ["path", { d: "M8.5 11.75L11.25 14.5L20.25 5.5", strokeLinejoin: "round" }],
  ],
});

/** Lock — private / locked session with left-side body aperture. */
export const Lock = createIcon({
  name: "Lock",
  category: "status",
  archetype: "aperture",
  tags: ["private", "security", "password", "locked"],
  nodes: [
    ["path", { d: "M7.75 10.5V7.25A4.25 4.25 0 0 1 16.25 7.25V10.5" }],
    [
      "path",
      {
        d: "M4.5 14V12A1.5 1.5 0 0 1 6 10.5H18A1.5 1.5 0 0 1 19.5 12V19A1.5 1.5 0 0 1 18 20.5H6A1.5 1.5 0 0 1 4.5 19V17.5",
      },
    ],
    ["circle", { cx: 12, cy: 15.25, r: 1.15, fill: "currentColor", stroke: "none" }],
  ],
});

/** Unlock — open / elevated session unlocked. */
export const Unlock = createIcon({
  name: "Unlock",
  category: "status",
  archetype: "aperture",
  tags: ["open", "security", "unlocked", "access"],
  nodes: [
    ["path", { d: "M7.75 10.5V7.25A4.25 4.25 0 0 1 15.85 5.5" }],
    [
      "path",
      {
        d: "M4.5 14V12A1.5 1.5 0 0 1 6 10.5H18A1.5 1.5 0 0 1 19.5 12V19A1.5 1.5 0 0 1 18 20.5H6A1.5 1.5 0 0 1 4.5 19V17.5",
      },
    ],
    ["circle", { cx: 12, cy: 15.25, r: 1.15, fill: "currentColor", stroke: "none" }],
  ],
});

/** Eye — visible / preview / show password. */
export const Eye = createIcon({
  name: "Eye",
  category: "status",
  archetype: "aperture",
  tags: ["view", "visible", "preview", "public"],
  nodes: [
    [
      "path",
      {
        d: "M2.5 12C4.75 7.5 8.15 5.5 12 5.5C15.85 5.5 19.25 7.5 21.5 12C19.25 16.5 15.85 18.5 12 18.5C9.5 18.5 7.15 17.65 5.25 15.9",
        strokeLinejoin: "round",
      },
    ],
    ["circle", { cx: 12, cy: 12, r: 2.85 }],
  ],
});

/** EyeOff — hidden / private / hide password (exact De Casteljau split of Eye + NE iris arc). */
export const EyeOff = createIcon({
  name: "EyeOff",
  category: "status",
  archetype: "aperture",
  tags: ["hide", "invisible", "private"],
  nodes: [
    [
      "path",
      {
        d: "M9.53 5.8C10.33 5.6 11.15 5.5 12 5.5C15.85 5.5 19.25 7.5 21.5 12C21 12.99 20.45 13.86 19.86 14.61",
        strokeLinejoin: "round",
      },
    ],
    [
      "path",
      {
        d: "M14.47 18.2C13.67 18.4 12.85 18.5 12 18.5C8.15 18.5 4.75 16.5 2.5 12C3 11.01 3.55 10.14 4.14 9.39",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M12.88 9.29A2.85 2.85 0 0 1 14.71 11.12" }],
    ["path", { d: "M3.25 3.25L20.75 20.75" }],
  ],
});

/** Key — app password / API key / credentials. */
export const Key = createIcon({
  name: "Key",
  category: "status",
  archetype: "aperture",
  tags: ["password", "token", "secret", "credentials"],
  nodes: [
    ["path", { d: "M3.65 9.2A4.5 4.5 0 1 1 6.8 12.35" }],
    [
      "path",
      {
        d: "M11.2 11.2L19.25 19.25L21.25 17.25M16.25 16.25L18.5 14",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Shield — trust / protection / permissions (without check). */
export const Shield = createIcon({
  name: "Shield",
  category: "status",
  archetype: "aperture",
  tags: ["security", "role", "admin", "protection"],
  nodes: [
    [
      "path",
      {
        d: "M19.5 9.6V11.6C19.5 16.35 16.25 19.55 12 21.25C7.75 19.55 4.5 16.35 4.5 11.6V5.4L12 2.75L17.4 4.65",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** ShieldAlert — security warning / unverified. */
export const ShieldAlert = createIcon({
  name: "ShieldAlert",
  category: "status",
  archetype: "aperture",
  tags: ["security-warning", "risk", "unverified"],
  nodes: [
    [
      "path",
      {
        d: "M19.5 9.6V11.6C19.5 16.35 16.25 19.55 12 21.25C7.75 19.55 4.5 16.35 4.5 11.6V5.4L12 2.75L17.4 4.65",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M12 8.25V13" }],
    ["circle", { cx: 12, cy: 16, r: 1, fill: "currentColor", stroke: "none" }],
  ],
});

/** Fingerprint — decentralized identity / DID / cryptographic proof with SW aperture. */
export const Fingerprint = createIcon({
  name: "Fingerprint",
  category: "status",
  archetype: "aperture",
  tags: ["did", "identity", "verification", "biometric"],
  nodes: [
    ["path", { d: "M5 10.5A7 7 0 0 1 19 10.5C19 13.75 18.5 16.5 17.5 19" }],
    ["path", { d: "M8.25 14.25V10.5A3.75 3.75 0 0 1 15.75 10.5C15.75 14.5 15 17.5 13.75 20" }],
    ["path", { d: "M12 10.75C12 14.25 11.25 17.25 9.75 19.75" }],
    ["path", { d: "M5.25 14C5.5 16 6.25 17.75 7.25 19.25" }],
  ],
});

/** Loader — spinning progress arc on canonical r=9.25 circle keyline. */
export const Loader = createIcon({
  name: "Loader",
  category: "status",
  archetype: "aperture",
  tags: ["spinner", "loading", "pending"],
  nodes: [["path", { d: "M21.25 12A9.25 9.25 0 1 1 12 2.75" }]],
});
