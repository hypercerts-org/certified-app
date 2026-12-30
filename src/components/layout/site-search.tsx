"use client";

// The site's search, from any page (in the sidebar; on tablet in the top bar;
// on phones in the floating bottom dock): Explore's first projects and accounts,
// and a shortcut to a pasted handle, DID or link (/api/search, server/hypercerts/search.ts). The
// last row, or Enter with no row picked, runs the search on Explore, with
// every result. In the sidebar, Ctrl K (⌘K on Apple devices) puts the cursor
// in it.
//
// The toolkit's Combobox does the typeahead's keyboard and ARIA; this keeps
// the fetch, the groups and the rows, after staging's global search.

import { Avatar, Button, Combobox, ComboboxOption, Dialog } from "@hypercerts-org/ui-react";
import { ArrowRight, Folder, Search } from "@hypercerts-org/ui-react/icons";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Fragment, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toAvatarProps } from "@/components/accounts/actor";
import { CloseOnRouteChange } from "@/components/ui/close-on-route-change";
import { useSettled } from "@/hooks/use-settled";
import { getExploreHref } from "@/lib/navigation/explore-state";
import { getSidebarSearchQueryOptions } from "@/lib/query-keys";
import { isDid, isHandle } from "@/lib/records/validate";
import type { SearchRow } from "@/server/hypercerts/search";

/** Keystrokes settle this long before a search goes out. */
const DEBOUNCE_MS = 250;
/** Shorter than this, a search would match nearly everything. */
const MIN_QUERY = 2;

const GROUP_LABEL: Record<SearchRow["kind"], string | null> = {
  go: null,
  project: "Projects",
  account: "Accounts",
};

type Item = SearchRow | { id: "explore"; kind: "explore"; href: string; title: string };

/** Runs `onPress` on Ctrl K / ⌘K while `target` is on screen. */
function useSearchShortcut(
  target: RefObject<HTMLElement | null>,
  onPress: () => void,
  enabled = true,
) {
  const press = useEffectEvent(onPress);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (!target.current || target.current.offsetParent === null) return;
      event.preventDefault();
      press();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, enabled]);
}

/** A row's picture: an account's avatar, a record's image, or its kind's icon. */
function RowPicture({ item }: { item: Item }) {
  if (item.kind === "explore") return <Search size={16} aria-hidden className="search-row-icon" />;
  if (item.kind === "go") return <ArrowRight size={16} aria-hidden className="search-row-icon" />;
  if (item.kind === "account") {
    return (
      <Avatar
        {...toAvatarProps({
          handle: null,
          displayName: item.title,
          avatarUrl: item.imageUrl,
          isOrganization: !item.round,
        })}
        size="sm"
      />
    );
  }
  if (item.imageUrl) {
    // biome-ignore lint/performance/noImgElement: Bluesky's CDN, already sized
    return <img src={item.imageUrl} alt="" className="search-row-image" loading="lazy" />;
  }
  return <Folder size={16} aria-hidden className="search-row-icon" />;
}

/**
 * The search box and its results. `shortcut`: Ctrl K / ⌘K focuses it, with
 * the hint shown (the sidebar's). `inline`: the results lie under the box
 * instead of over the page (the phone's dialog), and it takes the focus.
 * `onNavigate`: after a row or Enter leads somewhere.
 */
function SearchBox({
  shortcut: withShortcut = false,
  inline = false,
  autoFocus = false,
  inputRef: externalInputRef,
  onNavigate,
}: {
  shortcut?: boolean;
  inline?: boolean;
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const internalInput = useRef<HTMLInputElement>(null);
  const input = externalInputRef ?? internalInput;
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const query = useSettled(value.trim(), DEBOUNCE_MS);
  const searching = query.length >= MIN_QUERY;

  // The server can't know the platform, so the hint appears once mounted.
  const [shortcut, setShortcut] = useState<string | null>(null);
  useEffect(() => {
    if (inline || autoFocus) input.current?.focus();
    if (!withShortcut) return;
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent;
    setShortcut(/mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl K");
  }, [withShortcut, inline, autoFocus, input]);
  // Only while the sidebar's search input is visible (>= 64rem).
  useSearchShortcut(
    input,
    () => {
      input.current?.focus();
      input.current?.select();
    },
    withShortcut,
  );

  const results = useQuery(getSidebarSearchQueryOptions(query, searching));

  const data = searching ? results.data : undefined;
  const items: Item[] = searching
    ? [
        ...(data?.go ? [data.go] : []),
        ...(data?.projects ?? []),
        ...(data?.accounts ?? []),
        {
          id: "explore",
          kind: "explore",
          href: getExploreHref("all", `?q=${encodeURIComponent(query)}`),
          title: `Search Explore for “${query}”`,
        },
      ]
    : [];

  const go = (href: string) => {
    setOpen(false);
    setValue("");
    input.current?.blur();
    onNavigate?.();
    router.push(href);
  };

  return (
    <search>
      <form
        className="sidebar-search"
        // Enter with no row picked: open a pasted DID or handle directly, otherwise search Explore.
        onSubmit={(event) => {
          event.preventDefault();
          const typed = value.trim();
          if (!typed) {
            go("/explore");
            return;
          }
          const cleaned = typed.replace(/^@/, "");
          if (isDid(cleaned) || isHandle(cleaned)) {
            go(`/${isDid(cleaned) ? cleaned : encodeURIComponent(cleaned)}`);
            return;
          }
          go(getExploreHref("all", `?q=${encodeURIComponent(typed)}`));
        }}
      >
        <Combobox<Item>
          value={value}
          onValueChange={setValue}
          items={items}
          open={open && searching}
          onOpenChange={setOpen}
          label="Search Certified"
          placeholder={inline || autoFocus ? "Projects and accounts…" : "Search"}
          loading={searching && results.isFetching}
          emptyMessage={null}
          onSelect={(item) => go(item.href)}
          inputRef={input}
          size="sm"
          inline={inline}
          // Over the page, the list may be wider than the sidebar.
          listboxClassName={inline ? undefined : "sidebar-search-list"}
          leading={<Search size={16} aria-hidden />}
          trailing={
            shortcut && (
              <kbd className="sidebar-search-kbd" aria-hidden>
                {shortcut}
              </kbd>
            )
          }
          renderItem={({ item, index, ...option }) => {
            const group = item.kind === "explore" ? null : GROUP_LABEL[item.kind];
            const startsGroup = group && (index === 0 || items[index - 1].kind !== item.kind);
            return (
              <Fragment key={item.id}>
                {startsGroup && (
                  <li role="presentation" className="search-group">
                    {group}
                  </li>
                )}
                <ComboboxOption {...option}>
                  <span className="search-row">
                    <RowPicture item={item} />
                    <span className="search-row-text">
                      <span className="ellipsis" dir="auto">
                        {item.title}
                      </span>
                      {"meta" in item && item.meta && (
                        <span className="search-row-meta ellipsis" dir="auto">
                          {item.meta}
                        </span>
                      )}
                    </span>
                  </span>
                </ComboboxOption>
              </Fragment>
            );
          }}
        />
      </form>
    </search>
  );
}

/** The sidebar's search, with Ctrl K / ⌘K. */
export function SidebarSearch() {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The rail's button is only shown while the sidebar is collapsed.
  useSearchShortcut(buttonRef, () => setPopoverOpen(true));

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (railRef.current && !railRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPopoverOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  return (
    <>
      <div className="sidebar-search-expanded">
        <SearchBox shortcut />
      </div>
      <div ref={railRef} className="sidebar-search-rail">
        <button
          ref={buttonRef}
          type="button"
          className="sidebar-item sidebar-search-rail-btn"
          data-tooltip="Search (⌘K)"
          aria-label="Search Certified"
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          onClick={() => setPopoverOpen((open) => !open)}
        >
          <Search size={18} strokeWidth={1.5} aria-hidden />
        </button>
        {popoverOpen && (
          <div className="sidebar-search-popover" role="dialog" aria-label="Search Certified">
            <SearchBox autoFocus onNavigate={() => setPopoverOpen(false)} />
          </div>
        )}
      </div>
    </>
  );
}

/**
 * On narrow screens (no sidebar): a search button in the tablet header or phone
 * floating dock, opening search in a top-anchored modal dialog so the input
 * stays above the virtual keyboard on phones.
 */
export function MobileSearchButton({ variant = "icon" }: { variant?: "icon" | "dock" }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Mount the dialog and focus the search input synchronously inside the user
  // gesture so iOS Safari opens the software keyboard immediately. Snapshot
  // the prior focused element first because Dialog's focus trap mounts after
  // flushSync has already moved focus into the input.
  const openSearch = () => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    const active = document.activeElement;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : triggerRef.current;
    flushSync(() => setOpen(true));
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  const closeSearch = () => {
    const returnTo = previousFocusRef.current;
    previousFocusRef.current = null;
    setOpen(false);
    if (returnTo?.isConnected) {
      requestAnimationFrame(() => {
        if (returnTo.isConnected) returnTo.focus();
      });
    }
  };

  const closeOnNavigate = () => {
    previousFocusRef.current = null;
    setOpen(false);
  };

  // Dialog's own effect focuses the dialog container when opening; because
  // MobileSearchButton wraps Dialog, this parent effect runs immediately after
  // it in the same flush and keeps focus in the search input.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  // Only while this trigger is visible.
  useSearchShortcut(triggerRef, openSearch);

  return (
    <>
      <CloseOnRouteChange open={open} onClose={closeOnNavigate} />
      {variant === "dock" ? (
        <button
          ref={triggerRef}
          type="button"
          className="bottom-nav-item"
          aria-label="Search Certified"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openSearch}
        >
          <Search size={20} strokeWidth={1.5} aria-hidden />
        </button>
      ) : (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon"
          aria-label="Search Certified"
          onClick={openSearch}
        >
          <Search size={18} aria-hidden />
        </Button>
      )}
      <Dialog
        open={open}
        onClose={closeSearch}
        title="Search Certified"
        size="sm"
        className={variant === "dock" ? "dock-popover search-dialog" : "search-dialog"}
      >
        {open && <SearchBox inline inputRef={inputRef} onNavigate={closeOnNavigate} />}
      </Dialog>
    </>
  );
}
