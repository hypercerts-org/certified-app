// A list of every icon, for the tests that check them against the icon spec.

import * as actions from "./actions";
import * as arrows from "./arrows";
import * as communication from "./communication";
import * as domain from "./domain";
import * as editor from "./editor";
import * as media from "./media";
import * as navigation from "./navigation";
import * as status from "./status";
import type { CertifiedIcon, IconDefinition } from "./types";

const ALL_MODULES = [
  navigation,
  domain,
  arrows,
  actions,
  communication,
  status,
  media,
  editor,
] as const;

/**
 * Complete registry of all canonical Certified Pure Aperture icons,
 * used by automated spec tests and visual catalog generators.
 */
export const ICON_REGISTRY: readonly IconDefinition[] = ALL_MODULES.flatMap((mod) =>
  Object.values(mod).map((component) => {
    const icon = component as CertifiedIcon;
    return {
      name: icon.iconName,
      component: icon,
      nodes: icon.iconNodes,
      category: icon.category,
      archetype: icon.archetype,
      tags: icon.tags,
    };
  }),
);
