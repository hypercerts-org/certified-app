import { Apps, type CertifiedIcon, Explore, Feed, Graph } from "@/components/icons";
import { under } from "@/lib/routes";

// The app's pages outside the workspace, shared by the top bar (site-nav.tsx)
// and the sidebar (sidebar-nav.tsx), as workspace-sections.ts is for the
// workspace's.

export type SitePage = {
  readonly label: string;
  readonly icon: CertifiedIcon;
  readonly href: string;
  readonly isActive: (pathname: string) => boolean;
};

// The Feed follows your account, so it is signed-in only.
export const FEED_PAGE: SitePage = {
  label: "Feed",
  icon: Feed,
  href: "/feed",
  isActive: under("/feed"),
};

/** Network's pages: everyone's work. */
export const NETWORK_PAGES: readonly (SitePage & { readonly description: string })[] = [
  {
    label: "Explore",
    description: "Projects and accounts",
    href: "/explore",
    icon: Explore,
    isActive: under("/explore"),
  },
  {
    label: "Graph",
    description: "Endorsements and badges",
    href: "/graph",
    icon: Graph,
    isActive: under("/graph"),
  },
];

/** Other apps that work with the same account. */
export const APPS_PAGE: SitePage = {
  label: "Apps",
  icon: Apps,
  href: "/apps",
  isActive: under("/apps"),
};
