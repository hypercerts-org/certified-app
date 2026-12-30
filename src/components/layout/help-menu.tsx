"use client";

// The Help menu in the sidebar, the tablet top bar and the phone dock.

import { Button, Dialog, Popover, PopoverContent, PopoverTrigger } from "@hypercerts-org/ui-react";
import { ArrowUpRight, CircleHelp, MessageSquare } from "@hypercerts-org/ui-react/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { useFeedbackDialog } from "@/components/layout/feedback-dialog";
import { CloseOnRouteChange } from "@/components/ui/close-on-route-change";
import { LinkPending } from "@/components/ui/link-pending";

const EXTERNAL_LINKS = [
  { label: "Documentation", href: "https://docs.hypercerts.org" },
  { label: "About Hypercerts", href: "https://hypercerts.org" },
];

function HelpMenuList({
  pathname,
  onClose,
  onFeedback,
}: {
  pathname: string | null;
  onClose: () => void;
  onFeedback?: () => void;
}) {
  return (
    <ul className="menu-list">
      <li>
        <Link
          href="/help"
          className="menu-row"
          aria-current={pathname === "/help" ? "page" : undefined}
          // Already there: nothing loads, so the menu closes now. Otherwise
          // CloseOnRouteChange closes it once navigation finishes so LinkPending stays visible.
          onClick={() => {
            if (!pathname || pathname === "/help") onClose();
          }}
        >
          <CircleHelp size={16} aria-hidden />
          <span className="menu-row-text">Help &amp; FAQ</span>
          <LinkPending look="dim" />
        </Link>
      </li>
      {onFeedback && (
        <li>
          <button
            type="button"
            className="menu-row"
            onClick={() => {
              onClose();
              onFeedback();
            }}
          >
            <MessageSquare size={16} aria-hidden />
            <span className="menu-row-text">Send feedback</span>
          </button>
        </li>
      )}
      {EXTERNAL_LINKS.map((link) => (
        <li key={link.href}>
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="menu-row"
            onClick={onClose}
          >
            <span className="menu-row-text">{link.label}</span>
            <ArrowUpRight size={16} aria-hidden />
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * `className` styles the trigger as a row of the list it sits in. The menu
 * needs the address (below), so the prerendered shell shows the same Help
 * row until it is read.
 */
export function HelpMenu({ className }: { className: string }) {
  return (
    <Suspense fallback={<HelpRow className={className} />}>
      <HelpMenuHere className={className} />
    </Suspense>
  );
}

function HelpRow({ className }: { className: string }) {
  return (
    <button type="button" className={className} data-tooltip="Help" aria-label="Help">
      <HelpLabel />
    </button>
  );
}

function HelpLabel() {
  return (
    <>
      <CircleHelp size={18} strokeWidth={1.5} aria-hidden />
      <span className="sidebar-item-label">Help</span>
    </>
  );
}

/**
 * The menu is open on the page it was opened on: Help & FAQ stays in view,
 * marked, while its page loads, and the menu is gone once it arrives.
 */
function HelpMenuHere({ className }: { className: string }) {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (next: boolean) => setOpenOn(next ? pathname : null);
  return (
    <Popover
      kind="navigation"
      open={open}
      onOpenChange={setOpen}
      className="sidebar-account-popover"
    >
      <PopoverTrigger className={className} data-tooltip="Help" aria-label="Help">
        <HelpLabel />
      </PopoverTrigger>
      <PopoverContent label="Help" className="menu-panel">
        <HelpMenuList pathname={pathname} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function TabletHelpMenuView({ pathname }: { pathname: string | null }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { openFeedback, feedbackDialog } = useFeedbackDialog();
  return (
    <>
      <CloseOnRouteChange open={open} onClose={close} />
      <Popover kind="navigation" open={open} onOpenChange={setOpen} className="desktop-only">
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Help and feedback">
            <CircleHelp size={18} aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent label="Help & Support" align="end" className="menu-panel">
          <HelpMenuList pathname={pathname} onClose={close} onFeedback={openFeedback} />
        </PopoverContent>
      </Popover>
      {feedbackDialog}
    </>
  );
}

function TabletHelpMenuHere() {
  return <TabletHelpMenuView pathname={usePathname()} />;
}

/** Signed-out Help & Feedback popover in the tablet top bar (48rem–63.99rem). */
export function TabletHelpMenu() {
  return (
    <Suspense fallback={<TabletHelpMenuView pathname={null} />}>
      <TabletHelpMenuHere />
    </Suspense>
  );
}

function DockHelpButtonView({ pathname }: { pathname: string | null }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { openFeedback, feedbackDialog } = useFeedbackDialog();
  const active = pathname === "/help";
  return (
    <>
      <CloseOnRouteChange open={open} onClose={close} />
      <button
        type="button"
        className="bottom-nav-item"
        aria-label="Help"
        aria-current={active ? "page" : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <CircleHelp size={20} strokeWidth={active ? 2 : 1.5} aria-hidden />
      </button>
      <Dialog open={open} onClose={close} title="Help & Support" size="sm" className="dock-popover">
        <HelpMenuList pathname={pathname} onClose={close} onFeedback={openFeedback} />
      </Dialog>
      {feedbackDialog}
    </>
  );
}

function DockHelpButtonHere() {
  return <DockHelpButtonView pathname={usePathname()} />;
}

/** Signed-out Help & Support button in the phone floating dock (< 48rem). */
export function DockHelpButton() {
  return (
    <Suspense fallback={<DockHelpButtonView pathname={null} />}>
      <DockHelpButtonHere />
    </Suspense>
  );
}
