import { Apps, type CertifiedIcon, Explore, Feed, Funding, Graph } from "@/components/icons";
import { SETTINGS_PATH, under, WORKSPACE_PATH, workspaceSection } from "@/lib/routes";
import { isDid, isHandle } from "@/lib/validate";

// The app's pages outside the workspace, shared by the top bar and phone dock
// (site-destinations.tsx) and the sidebar (sidebar-nav.tsx), as
// workspace-sections.ts is for the workspace's.

export type SitePage = {
  readonly label: string;
  readonly icon: CertifiedIcon;
  readonly href: string;
  readonly isActive: (pathname: string) => boolean;
};

// The Feed follows your account, so it is signed-in only.
export const FEED_PAGE: SitePage & { readonly description: string } = {
  label: "Feed",
  description: "Updates from accounts you follow",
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
  {
    label: "Funding",
    description: "Receipts and funding flows",
    href: "/funding",
    icon: Funding,
    isActive: under("/funding"),
  },
];

/** Other apps that work with the same account. */
export const APPS_PAGE: SitePage = {
  label: "Apps",
  icon: Apps,
  href: "/apps",
  isActive: under("/apps"),
};

const WORKSPACE_SECTION_TITLES: Record<string, string> = {
  "": "Overview",
  "/projects": "Projects",
  "/groups": "Organizations",
  "/members": "Members",
  "/endorsements": "Recognition",
  "/badges": "Recognition",
  "/followers": "Recognition",
  "/lists": "Recognition",
  "/profile": "Profile",
};

const STATIC_PHONE_TITLES: readonly [string, string][] = [
  ...[FEED_PAGE, ...NETWORK_PAGES, APPS_PAGE].map((page): [string, string] => [
    page.href,
    page.label,
  ]),
  ["/help", "Help & FAQ"],
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
  ["/imprint", "Imprint"],
  ["/dsa", "Digital Services Act"],
];

const WORKSPACE_SUBPAGE_TITLES: readonly [RegExp, string][] = [
  [/\/workspace\/projects\/new-project(?:\/|$)/, "New project"],
  [/\/workspace\/projects\/new-update(?:\/|$)/, "Post an update"],
  [/\/workspace\/projects\/edit-project(?:\/|$)/, "Edit project"],
  [/\/workspace\/projects\/edit-activity(?:\/|$)/, "Edit activity"],
  [/\/workspace\/projects\/edit-update(?:\/|$)/, "Edit update"],
  [/\/workspace\/groups\/new(?:\/|$)/, "New organization"],
  [/\/workspace\/badges\/new(?:\/|$)/, "Create badge"],
  [/\/workspace\/members\/activity(?:\/|$)/, "Activity log"],
  [/\/workspace\/lists\/[^/]+(?:\/|$)/, "List"],
];

/**
 * The page title shown in the phone top bar across every route in `(site)` so
 * mobile pages share one consistent header pattern. Returns null only on `/`
 * (which redirects) or unrecognized paths.
 */
export function phoneHeaderTitle(pathname: string): string | null {
  for (const [base, title] of STATIC_PHONE_TITLES) {
    if (under(base)(pathname)) return title;
  }
  if (SETTINGS_PATH.test(pathname)) {
    return pathname === "/settings" || pathname.startsWith("/settings/")
      ? "Settings"
      : "Organization settings";
  }
  if (WORKSPACE_PATH.test(pathname)) {
    if (/\/edit(?:\/|$)/.test(pathname)) return "Profile";
    for (const [pattern, title] of WORKSPACE_SUBPAGE_TITLES) {
      if (pattern.test(pathname)) return title;
    }
    const section = workspaceSection(pathname);
    return WORKSPACE_SECTION_TITLES[section] ?? "Workspace";
  }

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const [actor, second, third] = segments;
  // Detail & profile routes live under a valid actor DID or handle.
  if (!isDid(actor) && !isHandle(actor)) return null;
  if (second === "project" && third) return "Project";
  if (second === "activity" && third) return "Activity";
  if (second === "badge" && third) return "Badge";
  if (second === "receipt" && third) return "Receipt";
  if (second === "lists" && third) return "List";
  return "Public Profile";
}
