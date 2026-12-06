"use client";

// Explore's controls, as on staging: the tabs (All, Activities, Projects,
// Accounts), then a toolbar with the search, list or gallery, and the sort;
// on Accounts, All, People or Organizations. All of it lives in the address
// (see lib/explore-state).

import { LoadingSpinner, SearchInput } from "@hypercerts-org/ui-react";
import { LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { LinkPending } from "@/components/link-pending";
import { ProfileTabsSkeleton } from "@/components/route-tabs";
import {
  type ExploreKind,
  type ExploreState,
  exploreFrom,
  exploreHref,
  exploreSearch,
} from "@/lib/explore-state";

const TABS: { kind: ExploreKind | "all"; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "projects", label: "Projects" },
  { kind: "accounts", label: "Accounts" },
];

function useExploreState(): ExploreState {
  return exploreFrom(Object.fromEntries(useSearchParams()));
}

/** The tabs, each keeping the search: a search on All carries over to Activities. */
export function ExploreTabs() {
  const pathname = usePathname();
  const { query } = useExploreState();
  const search = query ? `?q=${encodeURIComponent(query)}` : "";
  return (
    <nav aria-label="Explore" className="profile-tabs">
      {TABS.map((tab) => (
        <Link
          prefetch
          key={tab.kind}
          href={exploreHref(tab.kind, search)}
          className="profile-tab"
          aria-current={pathname === exploreHref(tab.kind) ? "page" : undefined}
        >
          {tab.label}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}

/** The tabs while the address is read: the same row, without links yet. */
export function ExploreTabsSkeleton() {
  return <ProfileTabsSkeleton labels={TABS.map((tab) => tab.label)} />;
}

const PLACEHOLDER: Record<ExploreKind | "all", string> = {
  all: "Search all of Explore",
  activities: "Search activities",
  projects: "Search projects",
  accounts: "Search accounts",
};

const ACCOUNT_TYPES = [
  { value: "all", label: "All" },
  { value: "people", label: "People" },
  { value: "organizations", label: "Organizations" },
] as const;

export function ExploreToolbar({ kind }: { kind: ExploreKind | "all" }) {
  const router = useRouter();
  const pathname = usePathname();
  const state = useExploreState();
  const [pending, startTransition] = useTransition();
  const go = (patch: Partial<ExploreState>) =>
    startTransition(() =>
      router.replace(`${pathname}${exploreSearch(state, patch)}`, { scroll: false }),
    );
  // List or gallery shows the same data: the address changes without a
  // request, and the list (which reads it) switches at once.
  const setView = (view: ExploreState["view"]) =>
    window.history.replaceState(null, "", `${pathname}${exploreSearch(state, { view })}`);

  return (
    <div className="stack">
      <div className="explore-toolbar">
        <SearchInput
          label={PLACEHOLDER[kind]}
          placeholder={PLACEHOLDER[kind]}
          value={state.query}
          debounceMs={300}
          className="explore-search"
          // A search covers the whole network, Featured or not.
          onChange={(next) => go({ query: next.trim().slice(0, 100), featured: false })}
        />
        {pending && <LoadingSpinner size={16} label="Updating results" />}
        {kind !== "all" && (
          <div className="explore-actions">
            {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
            <div className="work-filter-switch work-view-switch" role="group" aria-label="View">
              <button
                type="button"
                aria-pressed={state.view === "gallery"}
                className="work-filter-option work-view-option"
                onClick={() => setView("gallery")}
              >
                <LayoutGrid size={15} aria-hidden />
                Gallery
              </button>
              <button
                type="button"
                aria-pressed={state.view === "list"}
                className="work-filter-option work-view-option"
                onClick={() => setView("list")}
              >
                <List size={15} aria-hidden />
                List
              </button>
            </div>
          </div>
        )}
      </div>
      {kind === "accounts" && !state.featured && (
        <nav aria-label="Kind of account" className="segmented-links explore-types">
          {ACCOUNT_TYPES.map((type) => (
            <Link
              key={type.value}
              href={`${pathname}${exploreSearch(state, { type: type.value })}`}
              replace
              scroll={false}
              className="segmented-link"
              aria-current={state.type === type.value ? "page" : undefined}
            >
              {type.label}
              <LinkPending />
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/** The toolbar while the address is read: the search box's place, kept. */
export function ExploreToolbarSkeleton({ kind }: { kind: ExploreKind | "all" }) {
  return (
    <div className="explore-toolbar" aria-hidden>
      <SearchInput
        label={PLACEHOLDER[kind]}
        placeholder={PLACEHOLDER[kind]}
        value=""
        disabled
        onChange={() => {}}
        className="explore-search"
      />
    </div>
  );
}
