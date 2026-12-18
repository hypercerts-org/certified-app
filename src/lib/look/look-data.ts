// Server-safe catalog of built-in visual styles ("looks").
// Kept free of "use client" so `src/app/layout.tsx` and `src/lib/theme.ts` can
// inline the before-paint bootstrap script into `<head>` without pulling a
// client chunk into the root shell.

export const LOOKS = [
  {
    id: "certified",
    name: "Certified",
    description: "Warm stone tray, white sheet, Instrument Sans, and mineral teal.",
  },
  {
    id: "glass",
    name: "Glass",
    description: "Frosted translucent sheet over a luminous aura, specular rims, and crisp blue.",
  },
  {
    id: "bauhaus",
    name: "Bauhaus",
    description:
      "Geometric modernism: drafting paper, sharp corners, bold display, vermilion & cobalt.",
  },
  {
    id: "precision",
    name: "Precision",
    description:
      "High-craft minimal: gossamer hairlines, tight Inter tracking, and indigo signals.",
  },
  {
    id: "instrument",
    name: "Instrument",
    description:
      "Industrial hardware: matte casing, crisp mono legends, machined corners, signal orange.",
  },
  {
    id: "folio",
    name: "Folio",
    description:
      "Literary print journal: warm parchment, optical Newsreader serif, and terracotta.",
  },
  {
    id: "washi",
    name: "Washi",
    description: "Fine paper stationery: unbleached cream, dot-grid, Lora serif, and moss ink.",
  },
  {
    id: "fintech",
    name: "Fintech",
    description: "Executive slate: deep ink-navy type, elevated cards, and cobalt-violet accents.",
  },
  {
    id: "blueprint",
    name: "Blueprint",
    description:
      "Architectural drafting: vellum gridlines, Prussian cyanotype dark mode, sharp corners.",
  },
] as const;

import { type CustomLookId, isCustomLookId } from "./spec";

export type BuiltInLookId = (typeof LOOKS)[number]["id"];
export type LookId = BuiltInLookId | CustomLookId;

export const DEFAULT_LOOK: BuiltInLookId = "certified";

export const LOOK_STORAGE_KEY = "certified-look";

const LOOK_IDS: readonly string[] = LOOKS.map((look) => look.id);

function isBuiltInLookId(value: unknown): value is BuiltInLookId {
  return typeof value === "string" && LOOK_IDS.includes(value);
}

export function isLookId(value: unknown): value is LookId {
  return isBuiltInLookId(value) || isCustomLookId(value);
}

export function parseLookId(raw: string | null): LookId {
  return isLookId(raw) ? raw : DEFAULT_LOOK;
}

/** Non-default built-in IDs accepted by the before-paint `<head>` script. */
export const NON_DEFAULT_LOOK_IDS: readonly string[] = LOOKS.filter(
  (look) => look.id !== DEFAULT_LOOK,
).map((look) => look.id);
