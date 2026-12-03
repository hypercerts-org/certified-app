"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect } from "react";
import { SIDEBAR_STORAGE_KEY } from "@/lib/theme";

const ATTR = "data-sidebar-collapsed";

function setSidebarCollapsed(collapsed: boolean) {
  if (collapsed) {
    document.documentElement.setAttribute(ATTR, "true");
  } else {
    document.documentElement.removeAttribute(ATTR);
  }
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  // Notify maps and resize-aware components once the grid width changes.
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

function toggleSidebar() {
  const collapsed = document.documentElement.getAttribute(ATTR) === "true";
  setSidebarCollapsed(!collapsed);
}

/**
 * Toggle button in the sidebar header to collapse the desktop sidebar to an
 * icon rail or expand it again, plus global Cmd/Ctrl+B keyboard shortcut.
 */
export function SidebarToggleButton() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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

  return (
    <button
      type="button"
      className="sidebar-toggle-btn"
      aria-label="Toggle sidebar"
      title="Toggle sidebar (⌘B)"
      onClick={toggleSidebar}
    >
      <ChevronLeft size={12} strokeWidth={1.85} className="sidebar-icon-close" aria-hidden />
      <ChevronRight size={12} strokeWidth={1.85} className="sidebar-icon-open" aria-hidden />
    </button>
  );
}
