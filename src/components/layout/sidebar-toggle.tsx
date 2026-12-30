"use client";

// The button (and Ctrl/Cmd+B shortcut) that collapses the sidebar.

import { Tooltip } from "@hypercerts-org/ui-react";
import { ChevronLeft, ChevronRight } from "@hypercerts-org/ui-react/icons";
import { useEffect, useSyncExternalStore } from "react";
import { SIDEBAR_STORAGE_KEY } from "@/lib/look/theme";

const COLLAPSED_ATTRIBUTE = "data-sidebar-collapsed";

function setSidebarCollapsed(collapsed: boolean) {
  if (collapsed) {
    document.documentElement.setAttribute(COLLAPSED_ATTRIBUTE, "true");
  } else {
    document.documentElement.removeAttribute(COLLAPSED_ATTRIBUTE);
  }
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  // Notify maps and resize-aware components once the grid width changes.
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

const isCollapsed = () => document.documentElement.getAttribute(COLLAPSED_ATTRIBUTE) === "true";

function toggleSidebar() {
  setSidebarCollapsed(!isCollapsed());
}

/** Calls `onChange` when the sidebar collapses or expands (the button, ⌘B, the boot script). */
function subscribeToSidebar(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [COLLAPSED_ATTRIBUTE],
  });
  return () => observer.disconnect();
}

/**
 * Toggle button in the sidebar header to collapse the desktop sidebar to an
 * icon rail or expand it again, plus global Cmd/Ctrl+B keyboard shortcut.
 */
export function SidebarToggleButton() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Not while typing: in a field or the rich-text editor, Cmd/Ctrl+B is
      // bold (or whatever the field makes of it).
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || target?.closest("input, textarea, select, [contenteditable]"))
        return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "b"
      ) {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const collapsed = useSyncExternalStore(subscribeToSidebar, isCollapsed, () => false);

  return (
    <Tooltip
      content={`${collapsed ? "Expand" : "Collapse"} sidebar (⌘B)`}
      side="top"
      className="sidebar-toggle-tip"
    >
      <button
        type="button"
        className="sidebar-toggle-btn"
        aria-label="Sidebar"
        aria-expanded={!collapsed}
        aria-controls="app-sidebar"
        onClick={(event) => {
          toggleSidebar();
          // A pointer click moves the notch out from under the cursor as the
          // sidebar resizes, which would otherwise leave the tooltip pinned
          // open via :focus-within. Keep focus for keyboard activation.
          if (!event.currentTarget.matches(":focus-visible")) {
            event.currentTarget.blur();
          }
        }}
      >
        <ChevronLeft size={12} strokeWidth={1.85} className="sidebar-icon-close" aria-hidden />
        <ChevronRight size={12} strokeWidth={1.85} className="sidebar-icon-open" aria-hidden />
      </button>
    </Tooltip>
  );
}
