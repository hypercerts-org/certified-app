"use client";

import { BottomSheet } from "@hypercerts-org/ui-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, use, useMemo, useState } from "react";
import { Check, ChevronDown } from "@/components/icons";
import { LinkPending } from "@/components/link-pending";
import { PageTitle } from "@/components/page-title";
import { isWorkspaceNavItemActive, workspaceNavItems } from "@/components/workspace-sections";
import { safeDecodePathname } from "@/lib/validate";

// The workspace's sections below 64rem, where the app sidebar (which lists
// them from 64rem) gives way to the top bar and, on phones, the tab bar. The
// section's title is the switcher: "Projects ⌄" opens a sheet with every
// workspace section, the open one checked.

const SwitcherContext = createContext<{
  open: boolean;
  setOpen: (open: boolean) => void;
} | null>(null);

/** Around the workspace: lets its title (in the page) open its sections (in the layout). */
export function WorkspaceNavProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo(() => ({ open, setOpen }), [open]);
  return <SwitcherContext value={value}>{children}</SwitcherContext>;
}

/**
 * A workspace section's title, its one h1. Below 64rem it is also the button
 * that opens the sections; wider, plain text (the sidebar lists them).
 */
export function WorkspaceTitle({ children }: { children: ReactNode }) {
  const switcher = use(SwitcherContext);
  return (
    <PageTitle className="workspace-title workspace-title--section">
      {switcher ? (
        <>
          <span className="workspace-title-text">{children}</span>
          <button
            type="button"
            className="workspace-switch"
            aria-haspopup="dialog"
            aria-expanded={switcher.open}
            onClick={() => switcher.setOpen(true)}
          >
            {children}
            <span className="visually-hidden">, workspace sections</span>
            <ChevronDown
              size={24}
              strokeWidth={1.75}
              aria-hidden
              className="workspace-switch-icon"
            />
          </button>
        </>
      ) : (
        children
      )}
    </PageTitle>
  );
}

/** Workspace navigation sheet for `did` (`isGroup` adds Members and points Settings at the group). */
export function WorkspaceNav({ did, isGroup = false }: { did?: string; isGroup?: boolean }) {
  return (
    <WorkspaceNavView did={did} isGroup={isGroup} pathname={safeDecodePathname(usePathname())} />
  );
}

/** The sections' sheet for a known path; with no path (before the URL is read), nothing is checked. */
export function WorkspaceNavView({
  did,
  isGroup = false,
  pathname,
}: {
  did?: string;
  isGroup?: boolean;
  pathname?: string;
}) {
  const switcher = use(SwitcherContext);
  if (!switcher) return null;
  const close = () => switcher.setOpen(false);
  const items = workspaceNavItems({ did, isGroup });
  return (
    <BottomSheet open={switcher.open} onClose={close} title="Workspace">
      <nav aria-label="Workspace">
        <ul className="menu-list">
          {items.map((item) => {
            const Icon = item.icon;
            const current = Boolean(pathname && isWorkspaceNavItemActive(item, pathname));
            return (
              <li key={item.label}>
                <Link
                  prefetch
                  href={item.href}
                  className="menu-row"
                  aria-current={current ? "page" : undefined}
                  onClick={close}
                >
                  <Icon size={20} strokeWidth={1.5} aria-hidden />
                  <span className="menu-row-text">{item.label}</span>
                  {current && <Check size={16} aria-hidden />}
                  <LinkPending />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </BottomSheet>
  );
}
