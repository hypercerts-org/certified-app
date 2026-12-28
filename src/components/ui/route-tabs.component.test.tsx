import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let currentPathname = "/alice.bsky.social";

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
}));

vi.resetModules();
const { ProfileTabs, RouteTabs } = await import("./route-tabs");

const PROFILE_TABS = [
  { label: "Overview", path: "" },
  { label: "Projects", path: "/projects" },
  { label: "Lists", path: "/lists", nested: true },
  { label: "Followers", path: "/followers", also: ["/following"] },
  { label: "Receipt", path: "/receipt", onlyWhenCurrent: true },
] as const;

beforeEach(() => {
  currentPathname = "/alice.bsky.social";
});

describe("RouteTabs", () => {
  it("marks the active tab for the current pathname and builds tab hrefs from baseSegments", () => {
    currentPathname = "/alice.bsky.social/projects";
    render(<RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />);

    const nav = screen.getByRole("navigation", { name: "Profile sections" });
    const overview = within(nav).getByRole("link", { name: "Overview" });
    const projects = within(nav).getByRole("link", { name: "Projects" });

    expect(overview).toHaveAttribute("href", "/alice.bsky.social");
    expect(overview).not.toHaveAttribute("aria-current");
    expect(projects).toHaveAttribute("href", "/alice.bsky.social/projects");
    expect(projects).toHaveAttribute("aria-current", "page");
    expect(within(nav).queryByRole("link", { name: "Receipt" })).not.toBeInTheDocument();
  });

  it("matches nested paths, also aliases, onlyWhenCurrent tabs, and encoded/cased paths", () => {
    currentPathname = "/alice.bsky.social/lists/3list1";
    const { rerender } = render(
      <RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />,
    );
    expect(screen.getByRole("link", { name: "Lists" })).toHaveAttribute("aria-current", "page");

    currentPathname = "/alice.bsky.social/following";
    rerender(<RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />);
    expect(screen.getByRole("link", { name: "Followers" })).toHaveAttribute("aria-current", "page");

    currentPathname = "/alice.bsky.social/receipt";
    rerender(<RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />);
    expect(screen.getByRole("link", { name: "Receipt" })).toHaveAttribute("aria-current", "page");

    currentPathname = "/did%3Aplc%3Aabc123/Projects";
    rerender(<RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />);
    expect(screen.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps rendered tab hrefs same-origin even for crafted backslash or double-slash paths", () => {
    const origin = "https://certified.app";
    for (const rawPath of ["/%5Cevil.com/projects", "/\\evil.com", "//evil.com/projects"]) {
      currentPathname = rawPath;
      const { unmount } = render(
        <RouteTabs label="Profile sections" baseSegments={1} tabs={PROFILE_TABS} />,
      );

      for (const link of screen.getAllByRole("link")) {
        const href = link.getAttribute("href");
        expect(href).toBeTruthy();
        if (!href) continue;
        expect(new URL(href, origin).origin).toBe(origin);
      }
      unmount();
    }
  });
});

describe("ProfileTabs", () => {
  it("renders segmented links with optional counts and marks the active route", () => {
    currentPathname = "/alice.bsky.social/following";
    render(
      <ProfileTabs
        label="Connections"
        variant="segmented"
        tabs={[
          { label: "Followers", href: "/alice.bsky.social/followers", count: "12" },
          { label: "Following", href: "/alice.bsky.social/following", count: "4" },
        ]}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "Connections" });
    const followers = within(nav).getByRole("link", { name: /Followers\s*12/ });
    const following = within(nav).getByRole("link", { name: /Following\s*4/ });

    expect(followers).not.toHaveAttribute("aria-current");
    expect(following).toHaveAttribute("aria-current", "page");
  });
});
