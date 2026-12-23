// Types that describe an icon: its shapes, category and drawing style.

import type { ComponentType, SVGProps } from "react";

/** Allowed SVG primitives inside a Certified Pure Aperture icon. */
export type IconElementTag =
  | "path"
  | "circle"
  | "ellipse"
  | "rect"
  | "line"
  | "polyline"
  | "polygon";

/** Declarative SVG child node tuple: `[tag, attributes]`. */
export type IconNode = readonly [
  tag: IconElementTag,
  attrs: Readonly<Record<string, string | number>>,
];

/** Visual construction archetype defined in `docs/icons.md`. */
export type IconArchetype = "trust-ne" | "aperture" | "floating" | "stroke";

/** Functional grouping for catalog browsing and AI discovery. */
export type IconCategory =
  | "navigation"
  | "domain"
  | "arrows"
  | "actions"
  | "communication"
  | "status"
  | "media"
  | "editor";

/** Props accepted by every Certified icon component (drop-in compatible with Lucide). */
export interface CertifiedIconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  /** Pixel width and height of the icon (default: 24). */
  size?: number | string;
  /** Stroke width in 24x24 viewBox units (default: 1.5). */
  strokeWidth?: number | string;
  /** Keep stroke width constant in CSS pixels regardless of rendered `size`. */
  absoluteStrokeWidth?: boolean;
  /** Accessible title. When omitted, the icon defaults to `aria-hidden="true"`. */
  title?: string;
}

/** A Certified icon component with static metadata for tests and catalogs. */
export type CertifiedIcon = ComponentType<CertifiedIconProps> & {
  readonly iconName: string;
  readonly iconNodes: readonly IconNode[];
  readonly category: IconCategory;
  readonly archetype: IconArchetype;
  readonly tags: readonly string[];
};

/** Metadata descriptor stored in `ICON_REGISTRY`. */
export interface IconDefinition {
  readonly name: string;
  readonly component: CertifiedIcon;
  readonly nodes: readonly IconNode[];
  readonly category: IconCategory;
  readonly archetype: IconArchetype;
  readonly tags: readonly string[];
}
