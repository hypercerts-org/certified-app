/** An app built on the same AT Protocol account. */
export type App = {
  name: string;
  /** Short category label shown on the Apps showcase page. */
  category: string;
  /** One line, for compact lists (the landing page). */
  tagline: string;
  /** A sentence or two, for the Apps page. */
  description: string;
  logo: string;
  /** Landscape visual preview from the app's website, stored in public/apps. */
  preview: string;
  previewAlt: string;
  url: string;
};

// Apps built on the same AT Protocol account, in the order shown. To add one,
// put a square logo (about 256px) and a 16:9 preview image in public/apps and
// add an entry here.
export const APPS: readonly App[] = [
  {
    name: "Ma Earth",
    category: "Collective funding",
    tagline: "Collective funding for regenerating Earth",
    description:
      "Ma Earth runs collective funding rounds that direct community support and matching funds to community-led regeneration projects.",
    logo: "/apps/ma-earth.jpeg",
    preview: "/apps/ma-earth-preview.jpg",
    previewAlt: "Ma Earth topographic illustration and brandmark",
    url: "https://maearth.com",
  },
  {
    name: "GainForest",
    category: "Biodiversity",
    tagline: "Co-creating a fair future for nature stewards",
    description:
      "GainForest develops open nature tech that monitors ecosystems, captures field biodiversity observations, and rewards verifiable conservation outcomes.",
    logo: "/apps/gainforest.png",
    preview: "/apps/gainforest-preview.webp",
    previewAlt: "Monarch butterfly resting among tropical palm fronds",
    url: "https://gainforest.app",
  },
  {
    name: "Silvi",
    category: "Reforestation",
    tagline: "Reforestation done right",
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
    tagline: "Democratic governance for the digital age",
    description:
      "Simocracy lets people build AI digital twins of themselves and send them into governance, deliberation, and capital allocation.",
    logo: "/apps/simocracy.png",
    preview: "/apps/simocracy-preview.png",
    previewAlt: "Simocracy editorial illustration featuring AI digital twins for governance",
    url: "https://simocracy.org",
  },
];
