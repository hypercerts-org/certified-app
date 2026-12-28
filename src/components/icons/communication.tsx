// Icons for mail, comments and notifications.

import { createIcon } from "./create-icon";

/** Mail — envelope with left-edge aperture. */
export const Mail = createIcon({
  name: "Mail",
  category: "communication",
  archetype: "aperture",
  tags: ["email", "contact", "invite"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 10.25V6.25A1.5 1.5 0 0 1 4.25 4.75H19.75A1.5 1.5 0 0 1 21.25 6.25V17.75A1.5 1.5 0 0 1 19.75 19.25H4.25A1.5 1.5 0 0 1 2.75 17.75V14",
      },
    ],
    ["path", { d: "M3.25 6.5L12 12.75L20.75 6.5", strokeLinejoin: "round" }],
  ],
});

/** Inbox — symmetric tray with front lip and NE corner aperture above shelf. */
export const Inbox = createIcon({
  name: "Inbox",
  category: "communication",
  archetype: "aperture",
  tags: ["notifications", "messages", "tray"],
  nodes: [
    [
      "path",
      {
        d: "M19.76 8.5L21 12.5V18.25A1.5 1.5 0 0 1 19.5 19.75H4.5A1.5 1.5 0 0 1 3 18.25V12.5L5.25 5.25A1.5 1.5 0 0 1 6.7 4.25H14.5",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M3 12.5H8.5L10 15H14L15.5 12.5H21", strokeLinejoin: "round" }],
  ],
});

/** MessageCircle — round comment bubble with clean 3.57px SW aperture break. */
export const MessageCircle = createIcon({
  name: "MessageCircle",
  category: "communication",
  archetype: "aperture",
  tags: ["comment", "reply", "discussion"],
  nodes: [
    [
      "path",
      {
        d: "M6.2 19.75L3 20.5L4.01 15.31A8.75 8.75 0 1 1 9.74 20.2",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** MessageSquare — rectangular comment / feedback bubble with top-right aperture. */
export const MessageSquare = createIcon({
  name: "MessageSquare",
  category: "communication",
  archetype: "aperture",
  tags: ["feedback", "chat", "note"],
  nodes: [
    [
      "path",
      {
        d: "M20.75 8.25V15.5A1.5 1.5 0 0 1 19.25 17H7.5L3.25 20.5V5.25A1.5 1.5 0 0 1 4.75 3.75H17.25",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** MessageSquarePlus — add comment / new feedback thread. */
export const MessageSquarePlus = createIcon({
  name: "MessageSquarePlus",
  category: "communication",
  archetype: "aperture",
  tags: ["new-comment", "add-feedback"],
  nodes: [
    [
      "path",
      {
        d: "M20.75 10.5V15.5A1.5 1.5 0 0 1 19.25 17H7.5L3.25 20.5V5.25A1.5 1.5 0 0 1 4.75 3.75H14.25",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M18.25 3.25V8.75M15.5 6H21" }],
  ],
});

/** Bell — notifications with clear lower-left rim aperture. */
export const Bell = createIcon({
  name: "Bell",
  category: "communication",
  archetype: "aperture",
  tags: ["alerts", "notifications", "updates"],
  nodes: [
    [
      "path",
      { d: "M6 10.75V9.5A6 6 0 0 1 18 9.5V14.25L20 17.25H4L5.5 15", strokeLinejoin: "round" },
    ],
    ["path", { d: "M9.5 17.25A2.5 2.5 0 0 0 14.5 17.25" }],
  ],
});

/** BellOff — muted notifications with clean slash clearance. */
export const BellOff = createIcon({
  name: "BellOff",
  category: "communication",
  archetype: "aperture",
  tags: ["mute", "silent", "alerts-off"],
  nodes: [
    ["path", { d: "M18 14.25V9.5A6 6 0 0 0 8.85 4.4" }],
    ["path", { d: "M6 9.5V14.25L4 17.25H14.5", strokeLinejoin: "round" }],
    ["path", { d: "M9.5 17.25A2.5 2.5 0 0 0 14.5 17.25" }],
    ["path", { d: "M3.25 3.25L20.75 20.75" }],
  ],
});

/** Megaphone — centered announcement horn with right-mouth aperture. */
export const Megaphone = createIcon({
  name: "Megaphone",
  category: "communication",
  archetype: "aperture",
  tags: ["announce", "broadcast", "campaign"],
  nodes: [
    [
      "path",
      {
        d: "M19.5 9.25V3.75L10.25 8H5.5A1.25 1.25 0 0 0 4.25 9.25V12.75A1.25 1.25 0 0 0 5.5 14H10.25L19.5 18.25V12.75",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M8.25 14L9.5 20H12.5L11.5 14.5", strokeLinejoin: "round" }],
  ],
});

/** Heart — like / appreciate with clean 3.6px lower-left aperture. */
export const Heart = createIcon({
  name: "Heart",
  category: "communication",
  archetype: "aperture",
  tags: ["like", "favorite", "reaction"],
  nodes: [
    [
      "path",
      {
        d: "M12 20.25C12 20.25 20.5 15.25 20.5 9.25A4.75 4.75 0 0 0 12 6.35A4.75 4.75 0 0 0 3.5 9.25C3.5 12.75 6 15.85 9 18.1",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** ThumbsUp — endorse / upvote reaction. */
export const ThumbsUp = createIcon({
  name: "ThumbsUp",
  category: "communication",
  archetype: "aperture",
  tags: ["upvote", "approve", "like"],
  nodes: [
    ["path", { d: "M7.25 10.5V20H4A1 1 0 0 1 3 19V11.5A1 1 0 0 1 4 10.5Z" }],
    [
      "path",
      {
        d: "M7.25 10.5L11 3.75A2 2 0 0 1 13.75 5.5V9.5H19.25A1.75 1.75 0 0 1 20.95 11.6L19.65 18.6A1.75 1.75 0 0 1 17.95 20H11",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** ThumbsDown — downvote / disapprove reaction. */
export const ThumbsDown = createIcon({
  name: "ThumbsDown",
  category: "communication",
  archetype: "aperture",
  tags: ["downvote", "disapprove"],
  nodes: [
    ["path", { d: "M16.75 13.5V4H20A1 1 0 0 1 21 5V12.5A1 1 0 0 1 20 13.5Z" }],
    [
      "path",
      {
        d: "M16.75 13.5L13 20.25A2 2 0 0 1 10.25 18.5V14.5H4.75A1.75 1.75 0 0 1 3.05 12.4L4.35 5.4A1.75 1.75 0 0 1 6.05 4H13",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Star — featured / starred with lower-left aperture. */
export const Star = createIcon({
  name: "Star",
  category: "communication",
  archetype: "aperture",
  tags: ["favorite", "featured", "rating"],
  nodes: [
    [
      "path",
      {
        d: "M8.8 18.65L6.3 20L7.45 14.3L3.1 10.1L8.95 9.25L12 3.4L15.05 9.25L20.9 10.1L16.55 14.3L17.7 20L12 17",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** AtSign — handle / mention (@username). */
export const AtSign = createIcon({
  name: "AtSign",
  category: "communication",
  archetype: "aperture",
  tags: ["handle", "mention", "username", "atproto"],
  nodes: [
    ["circle", { cx: 12, cy: 12, r: 3.75 }],
    ["path", { d: "M15.75 8.25V13.25A2.5 2.5 0 0 0 20.75 13.25V12A8.75 8.75 0 1 0 15.75 19.9" }],
  ],
});

/** Hash — tag / scope / channel identifier. */
export const Hash = createIcon({
  name: "Hash",
  category: "communication",
  archetype: "stroke",
  tags: ["topic", "scope", "tag", "number"],
  nodes: [["path", { d: "M4.5 9H19.5M4.5 15H19.5M10 3.75L8 20.25M16 3.75L14 20.25" }]],
});

/** Tag — work scope / category label with SW aperture. */
export const Tag = createIcon({
  name: "Tag",
  category: "communication",
  archetype: "aperture",
  tags: ["label", "scope", "topic", "category"],
  nodes: [
    [
      "path",
      {
        d: "M7.75 17.5L3.5 13.25A1.5 1.5 0 0 1 3.5 11.1L11.1 3.5A1.5 1.5 0 0 1 12.15 3.05H19.25A1.5 1.5 0 0 1 20.75 4.55V11.65A1.5 1.5 0 0 1 20.3 12.7L12.7 20.3A1.5 1.5 0 0 1 10.6 20.3",
        strokeLinejoin: "round",
      },
    ],
    ["circle", { cx: 16.5, cy: 7.5, r: 1.25, fill: "currentColor", stroke: "none" }],
  ],
});

/** LifeBuoy — support / help center with cardinal spokes clear of the SW aperture. */
export const LifeBuoy = createIcon({
  name: "LifeBuoy",
  category: "communication",
  archetype: "aperture",
  tags: ["support", "help", "assistance"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["circle", { cx: 12, cy: 12, r: 3.75 }],
    ["path", { d: "M12 2.75V8.25M12 15.75V21.25M2.75 12H8.25M15.75 12H21.25" }],
  ],
});

/** Lightbulb — feature idea / suggestion with single clean SW shoulder aperture. */
export const Lightbulb = createIcon({
  name: "Lightbulb",
  category: "communication",
  archetype: "aperture",
  tags: ["idea", "feature", "tip", "suggestion"],
  nodes: [
    [
      "path",
      {
        d: "M7.09 12.19A6 6 0 1 1 15.69 13.48C15.1 14 15 14.9 15 15.75V17.25H9V15.5",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M9.75 20.5H14.25" }],
  ],
});

/** Bug — issue / bug report with crisp collar, clean head separation, and left-flank aperture. */
export const Bug = createIcon({
  name: "Bug",
  category: "communication",
  archetype: "aperture",
  tags: ["issue", "defect", "debug", "feedback"],
  nodes: [
    ["path", { d: "M9 8.5A3 3 0 0 1 15 8.5" }],
    ["path", { d: "M7.5 10.75V8.5H16.5V14.5A4.5 4.5 0 0 1 7.5 14.5V14" }],
    ["path", { d: "M12 8.5V19" }],
    [
      "path",
      {
        d: "M3.5 9.5H7.5M3.5 15.5H7.5M16.5 9.5H20.5M16.5 15.5H20.5M8.75 3.75L10.35 6M15.25 3.75L13.65 6",
      },
    ],
  ],
});
