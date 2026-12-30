"use client";

// Explore's controls, as on staging: the tabs (All, Projects, Accounts),
// then a toolbar with the search, list or gallery, and the sort;
// on Accounts, All, People or Organizations. All of it lives in the address
// (see lib/navigation/explore-state).

import { LoadingSpinner, SearchInput, SegmentedControl } from "@hypercerts-org/ui-react";
import { LayoutGrid, List } from "@hypercerts-org/ui-react/icons";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { LinkPending } from "@/components/ui/link-pending";
import { ProfileTabsSkeleton } from "@/components/ui/route-tabs";
import {
  type ExploreKind,
  type ExploreState,
  getExploreHref,
  getExploreSearch,
  parseExploreState,
} from "@/lib/navigation/explore-state";

const TABS: { kind: ExploreKind | "all"; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "projects", label: "Projects" },
  { kind: "accounts", label: "Accounts" },
];

function useExploreState(): ExploreState {
  return parseExploreState(Object.fromEntries(useSearchParams()));
}

/** The tabs, each keeping the search: a search on All carries over to Projects. */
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
          href={getExploreHref(tab.kind, search)}
          className="profile-tab"
          aria-current={pathname === getExploreHref(tab.kind) ? "page" : undefined}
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
      router.replace(`${pathname}${getExploreSearch(state, patch)}`, { scroll: false }),
    );
  // List or gallery shows the same data: the address changes without a
  // request, and the list (which reads it) switches at once.
  const setView = (view: ExploreState["view"]) =>
    window.history.replaceState(null, "", `${pathname}${getExploreSearch(state, { view })}`);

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
            <SegmentedControl
              label="View"
              className="work-view-switch"
              value={state.view}
              onChange={(next) => setView(next as ExploreState["view"])}
              options={[
                {
                  value: "gallery",
                  label: (
                    <>
                      <LayoutGrid size={15} aria-hidden />
                      Gallery
                    </>
                  ),
                },
                {
                  value: "list",
                  label: (
                    <>
                      <List size={15} aria-hidden />
                      List
                    </>
                  ),
                },
              ]}
            />
          </div>
        )}
      </div>
      {kind === "accounts" && !state.featured && (
        <nav aria-label="Kind of account" className="segmented-links explore-types">
          {ACCOUNT_TYPES.map((type) => (
            <Link
              key={type.value}
              href={`${pathname}${getExploreSearch(state, { type: type.value })}`}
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
