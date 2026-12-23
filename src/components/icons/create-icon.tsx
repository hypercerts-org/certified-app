// Builds an icon component from its shapes, with the icon set's shared stroke
// and size.

import { createElement } from "react";
import type {
  CertifiedIcon,
  CertifiedIconProps,
  IconArchetype,
  IconCategory,
  IconNode,
} from "./types";

/**
 * Default stroke weight for the Certified Pure Aperture icon system (24x24 grid).
 * Lighter and more editorial than Lucide's 2px default to pair with Instrument Sans.
 */
export const DEFAULT_STROKE_WIDTH = 1.5;

function stableNodeKey(tag: string, attrs: Readonly<Record<string, string | number>>): string {
  const sig = Object.entries(attrs)
    .map(([k, v]) => `${k}=${v}`)
    .join(";");
  return `${tag}:${sig}`;
}

function renderCertifiedSvg(nodes: readonly IconNode[], props: CertifiedIconProps) {
  const {
    size = 24,
    strokeWidth = DEFAULT_STROKE_WIDTH,
    absoluteStrokeWidth = false,
    title,
    color = "currentColor",
    className,
    children,
    ...rest
  } = props;

  const computedStrokeWidth =
    absoluteStrokeWidth && typeof size === "number" && size > 0
      ? (Number(strokeWidth) * 24) / size
      : strokeWidth;

  const hasAccessibleName = Boolean(title || rest["aria-label"] || rest["aria-labelledby"]);

  return createElement(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: color,
      strokeWidth: computedStrokeWidth,
      strokeLinecap: "butt",
      strokeLinejoin: "miter",
      strokeMiterlimit: 3,
      className,
      ...(hasAccessibleName ? { role: "img" } : { "aria-hidden": rest["aria-hidden"] ?? true }),
      ...rest,
    },
    title ? createElement("title", { key: "__title" }, title) : null,
    ...nodes.map(([tag, attrs]) =>
      createElement(tag, { ...attrs, key: stableNodeKey(tag, attrs) }),
    ),
    children,
  );
}

export function createIcon(options: {
  name: string;
  category: IconCategory;
  archetype: IconArchetype;
  tags: readonly string[];
  nodes: readonly IconNode[];
}): CertifiedIcon {
  const { name, category, archetype, tags, nodes } = options;

  const component = Object.assign((props: CertifiedIconProps) => renderCertifiedSvg(nodes, props), {
    displayName: name,
    iconName: name,
    iconNodes: nodes,
    category,
    archetype,
    tags,
  });

  return component as CertifiedIcon;
}
