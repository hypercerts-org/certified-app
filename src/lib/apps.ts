// The connected apps shown on the Apps page and the landing page.

/** An app built on the same AT Protocol account. */
export type App = {
  name: string;
  /** Short category tag shown on compact ecosystem tiles. */
  category: string;
  /** Semantic provenance accent aligned with hypercerts.org's 4-dot grammar. */
  accent: "pine" | "terracotta" | "ochre" | "indigo";
  /** One line, for compact lists (the landing page). */
  tagline: string;
  /** A sentence or two, for the Apps page. */
  description: string;
  logo: string;
  /** Landscape visual preview from the app's website, stored in public/apps. */
  preview: string;
  previewAlt: string;
  url: string;
  /** Whether to feature on the `/welcome` ecosystem wall (all apps appear on `/apps`). */
  featuredOnLanding?: boolean;
};

// Apps built on the same AT Protocol account, in the order shown. To add one,
// put a square logo (about 256px) and a 16:9 preview image in public/apps and
// add an entry here.
export const APPS: readonly App[] = [
  {
    name: "Ma Earth",
    category: "Funding",
    accent: "terracotta",
    tagline: "Collective funding rounds for regenerative projects",
    description:
      "Ma Earth runs collective funding rounds that direct community support and matching funds to community-led regeneration projects.",
    logo: "/apps/ma-earth.jpeg",
    preview: "/apps/ma-earth-preview.jpg",
    previewAlt: "Ma Earth topographic illustration and brandmark",
    url: "https://maearth.com",
    featuredOnLanding: true,
  },
  {
    name: "GainForest",
    category: "Field data",
    accent: "ochre",
    tagline: "Biodiversity monitoring and field data for nature stewards",
    description:
      "GainForest develops open nature tech that monitors ecosystems, captures field biodiversity observations, and rewards verifiable conservation outcomes.",
    logo: "/apps/gainforest.png",
    preview: "/apps/gainforest-preview.webp",
    previewAlt: "Monarch butterfly resting among tropical palm fronds",
    url: "https://gainforest.app",
    featuredOnLanding: true,
  },
  {
    name: "Silvi",
    category: "Reforestation",
    accent: "pine",
    tagline: "Tree-planting tracking and community reforestation",
    description:
      "Silvi connects funders with tree stewards and verifies community-led reforestation through satellite, drone, and on-the-ground monitoring.",
    logo: "/apps/silvi.png",
    preview: "/apps/silvi-preview.jpg",
    previewAlt: "Overhead forest canopy map showing monitored tree pins in Silvi",
    url: "https://silvi.earth",
  },
  {
    name: "Simocracy",
    category: "Governance",
    accent: "indigo",
    tagline: "Democratic governance and capital allocation",
    description:
      "Simocracy lets people build AI digital twins of themselves and send them into governance, deliberation, and capital allocation.",
    logo: "/apps/simocracy.png",
    preview: "/apps/simocracy-preview.png",
    previewAlt: "Simocracy editorial illustration featuring AI digital twins for governance",
    url: "https://simocracy.org",
    featuredOnLanding: true,
  },
];
