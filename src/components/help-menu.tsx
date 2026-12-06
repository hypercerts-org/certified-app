"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@hypercerts-org/ui-react";
import { ArrowUpRight, CircleHelp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

const EXTERNAL_LINKS = [
  { label: "Documentation", href: "https://docs.hypercerts.org" },
  { label: "About Hypercerts", href: "https://hypercerts.org" },
];

/** `className` styles the trigger as a row of the list it sits in. */
export function HelpMenu({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      kind="navigation"
      open={open}
      onOpenChange={setOpen}
      className="sidebar-account-popover"
    >
      <PopoverTrigger className={className} data-tooltip="Help" aria-label="Help">
        <CircleHelp size={18} strokeWidth={1.5} aria-hidden />
        <span className="sidebar-item-label">Help</span>
      </PopoverTrigger>
      <PopoverContent label="Help" className="menu-panel">
        <ul className="menu-list">
          <li>
            <Link href="/help" className="menu-row" onClick={() => setOpen(false)}>
              <span className="menu-row-text">Help &amp; FAQ</span>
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
