"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@hypercerts-org/ui-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { ArrowUpRight, CircleHelp } from "@/components/icons";
import { LinkPending } from "@/components/link-pending";

const EXTERNAL_LINKS = [
  { label: "Documentation", href: "https://docs.hypercerts.org" },
  { label: "About Hypercerts", href: "https://hypercerts.org" },
];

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
        <ul className="menu-list">
          <li>
            <Link
              href="/help"
              className="menu-row"
              // Already there: nothing loads, so the menu closes now.
              onClick={() => pathname === "/help" && setOpen(false)}
            >
              <span className="menu-row-text">Help &amp; FAQ</span>
              <LinkPending look="dim" />
            </Link>
          </li>
          {EXTERNAL_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="menu-row"
                onClick={() => setOpen(false)}
              >
                <span className="menu-row-text">{link.label}</span>
                <ArrowUpRight size={16} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
