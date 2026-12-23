// Icons for Hypercerts records, such as activities, badges, evaluations and
// funding.

import { createIcon } from "./create-icon";

/** Recognition / Endorsement — Certified ribbon seal with NE aperture checkmark. */
export const Recognition = createIcon({
  name: "Recognition",
  category: "domain",
  archetype: "trust-ne",
  tags: ["award", "endorsement", "medal", "trust"],
  nodes: [
    ["path", { d: "M17.55 10.75A5.75 5.75 0 1 1 14.3 4" }],
    ["path", { d: "M9.6 9.35L11.35 11.1L16.5 5.95", strokeLinejoin: "round" }],
    [
      "path",
      {
        d: "M8.6 14.2L7.35 21.25L12 18.65L16.65 21.25L15.4 14.2",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Badge — symmetric 10-lobe notary rosette with NE aperture checkmark. */
export const Badge = createIcon({
  name: "Badge",
  category: "domain",
  archetype: "trust-ne",
  tags: ["credential", "verified", "seal", "program"],
  nodes: [
    [
      "path",
      {
        d: "M19.75 12L20.94 14.9L18.27 16.56L17.53 19.6L14.39 19.37L12 21.4L9.61 19.37L6.47 19.6L5.73 16.56L3.06 14.9L4.25 12L3.06 9.1L5.73 7.44L6.47 4.4L9.61 4.63L12 2.6L14.39 4.63",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M9 12.25L11.15 14.4L18.75 6.8", strokeLinejoin: "round" }],
  ],
});

/** Evaluation — architectural shield with NE aperture checkmark. */
export const Evaluation = createIcon({
  name: "Evaluation",
  category: "domain",
  archetype: "trust-ne",
  tags: ["evaluator", "shield", "attestation", "audit", "verified"],
  nodes: [
    [
      "path",
      {
        d: "M19.5 9.6V11.6C19.5 16.35 16.25 19.55 12 21.25C7.75 19.55 4.5 16.35 4.5 11.6V5.4L12 2.75L16.5 4.34",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M9 11.6L11.2 13.8L18.75 6.25", strokeLinejoin: "round" }],
  ],
});

/** Activity — Certified work record card with NE aperture checkmark and text lines. */
export const Activity = createIcon({
  name: "Activity",
  category: "domain",
  archetype: "trust-ne",
  tags: ["hypercert", "work", "claim", "record"],
  nodes: [
    [
      "path",
      {
        d: "M19.75 10.5V19.75A1.5 1.5 0 0 1 18.25 21.25H5.75A1.5 1.5 0 0 1 4.25 19.75V4.25A1.5 1.5 0 0 1 5.75 2.75H15.25",
      },
    ],
    ["path", { d: "M9.25 8.75L11.25 10.75L18.25 3.75", strokeLinejoin: "round" }],
    ["path", { d: "M8 14.5H16M8 17.5H13.25" }],
  ],
});

/** Measurement — 3 narrow outlined bars floating cleanly above an open L-axis. */
export const Measurement = createIcon({
  name: "Measurement",
  category: "domain",
  archetype: "aperture",
  tags: ["metrics", "chart", "impact", "data"],
  nodes: [
    ["path", { d: "M3.5 3.75V16.25" }],
    ["path", { d: "M3.5 19.75H21" }],
    ["rect", { x: 6.5, y: 12.25, width: 2.75, height: 4.75, rx: 0.5 }],
    ["rect", { x: 12, y: 5.75, width: 2.75, height: 11.25, rx: 0.5 }],
    ["rect", { x: 17.5, y: 9.25, width: 2.75, height: 7.75, rx: 0.5 }],
  ],
});

/** Funding — archival grant voucher with coin ring and left-edge aperture. */
export const Funding = createIcon({
  name: "Funding",
  category: "domain",
  archetype: "aperture",
  tags: ["grant", "receipt", "donation", "money", "gift"],
  nodes: [
    [
      "path",
      {
        d: "M2.75 10.1V6.5A1.5 1.5 0 0 1 4.25 5H19.75A1.5 1.5 0 0 1 21.25 6.5V17.5A1.5 1.5 0 0 1 19.75 19H4.25A1.5 1.5 0 0 1 2.75 17.5V13.9",
      },
    ],
    ["circle", { cx: 12, cy: 12, r: 3.1 }],
    ["circle", { cx: 6.25, cy: 12, r: 0.95, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 17.75, cy: 12, r: 0.95, fill: "currentColor", stroke: "none" }],
  ],
});

/** Update — archival pen nib writing above a crisp baseline with floating rule gap. */
export const Update = createIcon({
  name: "Update",
  category: "domain",
  archetype: "floating",
  tags: ["post", "write", "journal", "progress"],
  nodes: [
    ["path", { d: "M15.75 3.75L20.25 8.25L9.75 18.75L4 20L5.25 14.25Z", strokeLinejoin: "round" }],
    ["path", { d: "M13.25 6.25L17.75 10.75" }],
    ["path", { d: "M13.25 19.75H20.5" }],
  ],
});

/** ListChecks — curated list with two checkmarks and an open circle row. */
export const ListChecks = createIcon({
  name: "ListChecks",
  category: "domain",
  archetype: "stroke",
  tags: ["collection", "curated", "checklist", "tasks"],
  nodes: [
    ["path", { d: "M3.75 6.6L5.1 8L8 4.9", strokeLinejoin: "round" }],
    ["path", { d: "M3.75 12.6L5.1 14L8 10.9", strokeLinejoin: "round" }],
    ["circle", { cx: 5.5, cy: 18, r: 1.45 }],
    ["path", { d: "M11.5 6.5H20.5M11.5 12.5H20.5M11.5 18H18" }],
  ],
});

/** List — clean 3-row bulleted list. */
export const List = createIcon({
  name: "List",
  category: "domain",
  archetype: "stroke",
  tags: ["rows", "items", "index"],
  nodes: [
    ["circle", { cx: 4.5, cy: 6.5, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 4.5, cy: 12, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 4.5, cy: 17.5, r: 1.15, fill: "currentColor", stroke: "none" }],
    ["path", { d: "M9 6.5H20.5M9 12H20.5M9 17.5H20.5" }],
  ],
});

/** ListPlus — add an item to a curated list. */
export const ListPlus = createIcon({
  name: "ListPlus",
  category: "domain",
  archetype: "stroke",
  tags: ["collection", "add", "curate"],
  nodes: [
    ["path", { d: "M3.5 6.5H17.5M3.5 12H14.5M3.5 17.5H11.5" }],
    ["path", { d: "M17.5 13.5V20.5M14 17H21" }],
  ],
});

/** Attachment — geometric paperclip for evidence and reports. */
export const Attachment = createIcon({
  name: "Attachment",
  category: "domain",
  archetype: "stroke",
  tags: ["paperclip", "evidence", "document", "proof"],
  nodes: [
    [
      "path",
      {
        d: "M19.25 11L11.25 19A4.25 4.25 0 0 1 5.25 13L13.5 4.75A2.75 2.75 0 0 1 17.4 8.65L9.15 16.9A1.25 1.25 0 0 1 7.4 15.15L14.5 8.05",
        strokeLinejoin: "round",
      },
    ],
  ],
});

/** Location — cartographic map pin with SW aperture cut. */
export const Location = createIcon({
  name: "Location",
  category: "domain",
  archetype: "aperture",
  tags: ["map-pin", "place", "geography", "site"],
  nodes: [
    [
      "path",
      {
        d: "M12 20.75C12 20.75 18.25 15.1 18.25 9.75A6.25 6.25 0 1 0 5.75 9.75C5.75 12.6 7.5 15.4 9.25 17.5",
      },
    ],
    ["circle", { cx: 12, cy: 9.75, r: 2.25 }],
  ],
});

/** Organization — architectural building with NE tower-corner aperture. */
export const Organization = createIcon({
  name: "Organization",
  category: "domain",
  archetype: "aperture",
  tags: ["building", "group", "institution", "org"],
  nodes: [
    ["path", { d: "M5.5 20.5V4.75A1.25 1.25 0 0 1 6.75 3.5H12.2" }],
    ["path", { d: "M15.5 6.8V20.5" }],
    ["path", { d: "M15.5 9.5H18.25A1.25 1.25 0 0 1 19.5 10.75V20.5" }],
    ["path", { d: "M3 20.5H21" }],
    ["path", { d: "M9 7.5H12M9 11H12M9 14.5H12" }],
    ["path", { d: "M10.5 20.5V17.5" }],
  ],
});

/** Users / Members — two people with open lead right shoulder. */
export const Users = createIcon({
  name: "Users",
  category: "domain",
  archetype: "aperture",
  tags: ["members", "organizations", "team", "contributors", "followers"],
  nodes: [
    ["circle", { cx: 9.25, cy: 7.5, r: 3.25 }],
    ["path", { d: "M3.25 20V18.25C3.25 15.65 5.45 14 9.25 14C11.4 14 13.1 14.55 14.05 15.5" }],
    ["path", { d: "M15.1 5.3A2.6 2.6 0 1 1 15.1 10.2" }],
    ["path", { d: "M16.5 14.4C19.15 14.75 20.75 16.2 20.75 18.4V20" }],
  ],
});

/** User / Profile — single person silhouette with open right shoulder. */
export const User = createIcon({
  name: "User",
  category: "domain",
  archetype: "aperture",
  tags: ["profile", "account", "person", "actor"],
  nodes: [
    ["circle", { cx: 12, cy: 7.75, r: 3.65 }],
    ["path", { d: "M4.5 20.25V18.6C4.5 15.6 7.3 13.75 12 13.75C15.85 13.75 18.45 15 19.25 17.2" }],
  ],
});

/** UserPlus — invite / follow / add contributor. */
export const UserPlus = createIcon({
  name: "UserPlus",
  category: "domain",
  archetype: "aperture",
  tags: ["follow", "invite", "add-member", "contributor"],
  nodes: [
    ["circle", { cx: 9.25, cy: 7.5, r: 3.25 }],
    ["path", { d: "M3.25 20V18.25C3.25 15.65 5.45 14 9.25 14C11.9 14 13.85 14.8 14.75 16.2" }],
    ["path", { d: "M18.25 8.25V14.25M15.25 11.25H21.25" }],
  ],
});

/** UserCheck — verified member / following. */
export const UserCheck = createIcon({
  name: "UserCheck",
  category: "domain",
  archetype: "trust-ne",
  tags: ["following", "verified-user", "approved"],
  nodes: [
    ["circle", { cx: 9.25, cy: 7.5, r: 3.25 }],
    ["path", { d: "M3.25 20V18.25C3.25 15.65 5.45 14 9.25 14C11.9 14 13.85 14.8 14.75 16.2" }],
    ["path", { d: "M15.5 11.25L17.35 13.1L21.25 9.2", strokeLinejoin: "round" }],
  ],
});

/** UserMinus — remove member / unfollow. */
export const UserMinus = createIcon({
  name: "UserMinus",
  category: "domain",
  archetype: "aperture",
  tags: ["unfollow", "remove-member"],
  nodes: [
    ["circle", { cx: 9.25, cy: 7.5, r: 3.25 }],
    ["path", { d: "M3.25 20V18.25C3.25 15.65 5.45 14 9.25 14C11.9 14 13.85 14.8 14.75 16.2" }],
    ["path", { d: "M15.5 11.25H21.25" }],
  ],
});

/** Leaf — ecological / environmental impact work. */
export const Leaf = createIcon({
  name: "Leaf",
  category: "domain",
  archetype: "aperture",
  tags: ["climate", "nature", "ecology", "impact"],
  nodes: [
    [
      "path",
      {
        d: "M19.75 4.25C13.25 4.25 7.25 7.25 5.75 13.25C5.25 15.25 5.5 17 6.5 18.25C7.75 19.25 9.5 19.5 11.5 19C16.25 17.8 19.1 13.5 19.65 8.5",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M4.25 20.25L14 10.5" }],
  ],
});

/** Sprout — early-stage project or regeneration. */
export const Sprout = createIcon({
  name: "Sprout",
  category: "domain",
  archetype: "stroke",
  tags: ["growth", "regeneration", "planting", "seed"],
  nodes: [
    ["path", { d: "M12 20.5V12.5" }],
    [
      "path",
      { d: "M12 12.5C12 8.75 15 6 19.5 6C19.5 10.25 16.75 13 12 12.5Z", strokeLinejoin: "round" },
    ],
    [
      "path",
      { d: "M12 14.5C12 11.25 9.5 9 5.5 9C5.5 12.5 7.75 14.75 12 14.5Z", strokeLinejoin: "round" },
    ],
    ["path", { d: "M7.5 20.5H16.5" }],
  ],
});

/** Globe — open web / global / decentralized network. */
export const Globe = createIcon({
  name: "Globe",
  category: "domain",
  archetype: "aperture",
  tags: ["world", "web", "public", "protocol", "atproto"],
  nodes: [
    ["path", { d: "M3.07 14.39A9.25 9.25 0 1 1 8.09 20.38" }],
    ["path", { d: "M3 12H21" }],
    ["path", { d: "M12 2.75C14.75 5.4 16 8.5 16 12C16 15.5 14.75 18.6 12 21.25" }],
    ["path", { d: "M12 2.75C9.25 5.4 8 8.5 8 12C8 15.5 9.25 18.6 12 21.25" }],
  ],
});

/** Scale — governance, fairness, evaluation balance. */
export const Scale = createIcon({
  name: "Scale",
  category: "domain",
  archetype: "stroke",
  tags: ["governance", "justice", "balance", "review"],
  nodes: [
    ["path", { d: "M12 3.5V20.5M7.5 20.5H16.5M4.5 7H19.5" }],
    ["path", { d: "M5.5 7L2.75 13.5H8.25L5.5 7", strokeLinejoin: "round" }],
    ["path", { d: "M18.5 7L15.75 13.5H21.25L18.5 7", strokeLinejoin: "round" }],
    ["path", { d: "M2.75 13.5A3.1 3.1 0 0 0 8.25 13.5M15.75 13.5A3.1 3.1 0 0 0 21.25 13.5" }],
  ],
});

/** Coins — overlapping multi-currency coins with canonical SW aperture on front coin. */
export const Coins = createIcon({
  name: "Coins",
  category: "domain",
  archetype: "aperture",
  tags: ["currency", "treasury", "grants", "budget"],
  nodes: [
    ["path", { d: "M3.69 10.42A5.5 5.5 0 1 1 6.68 13.98" }],
    ["path", { d: "M14.47 9.53A5.5 5.5 0 1 1 9.53 14.47" }],
    ["path", { d: "M9 7V11" }],
  ],
});

/** Sparkles — highlights, featured work, AI assist. */
export const Sparkles = createIcon({
  name: "Sparkles",
  category: "domain",
  archetype: "stroke",
  tags: ["featured", "new", "ai", "highlight"],
  nodes: [
    [
      "path",
      {
        d: "M10.5 3.25L12.1 8.4L17.25 10L12.1 11.6L10.5 16.75L8.9 11.6L3.75 10L8.9 8.4Z",
        strokeLinejoin: "round",
      },
    ],
    ["path", { d: "M18.25 14.5V19.5M15.75 17H20.75" }],
  ],
});
