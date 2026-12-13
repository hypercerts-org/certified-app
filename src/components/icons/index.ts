// Category exports (pure re-exports so bundlers tree-shake unused icons)
export * from "./actions";
export * from "./arrows";
export * from "./communication";
export { createIcon, DEFAULT_STROKE_WIDTH } from "./create-icon";
export * from "./domain";
// Semantic aliases for ergonomics (canonical names remain in ICON_REGISTRY)
export { User as Profile } from "./domain";
export * from "./editor";
export * from "./media";
export { MapIcon as Map } from "./media";
export * from "./navigation";
export { ICON_REGISTRY } from "./registry";
export * from "./status";
export type {
  CertifiedIcon,
  CertifiedIconProps,
  IconArchetype,
  IconCategory,
  IconDefinition,
  IconElementTag,
  IconNode,
} from "./types";
