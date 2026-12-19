"use client";

// Interactive /funding network explorer orchestrator:
// - Single useReducer state synced in-place to URL (?view=, ?currency=, ?range=, ?q=, ?project=, ?actor=)
// - Headline .funding-stats -> Toolkit underline Tabs -> 2-row controls stack -> Active view -> Latest receipts
// - Desktop fullscreen HUD for Projects & Flow; Mobile fullscreen HUD for Flow (reusing /graph's pattern)

import { Banner, Button, Skeleton, Tab, TabList, TabPanel, Tabs } from "@hypercerts-org/ui-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Minimize } from "@/components/icons";
import {
  ConfirmedByChips,
  FundingStatsStrip,
  FundingToolbar,
  MobileFiltersDialog,
} from "@/components/network/funding-filters";
import { FundingFlowChart } from "@/components/network/funding-flow-chart";
import { FundingAccountsView } from "@/components/network/funding-leaderboards";
import { FundingLedgerRows, LatestReceiptsStrip } from "@/components/network/funding-ledger-view";
import { FundingProjectsView } from "@/components/network/funding-projects-view";
import {
  buildFundingUrlQuery,
  fundingExplorerReducer,
  initialExplorerState,
  parseFundingUrlParams,
} from "@/components/network/funding-reducer";
import { FundingTimelineChart } from "@/components/network/funding-timeline-chart";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import {
  useFullscreenOverlay,
  useIsPhoneViewport,
} from "@/components/network/use-fullscreen-overlay";
import { formatCount, formatCurrency } from "@/lib/format";
import { computeFundingFlow } from "@/lib/network/funding-layout";
import {
  aggregateAccounts,
  aggregateByProject,
  decodeFundingDataset,
  filterFundingReceipts,
  isActiveFilterTruncated,
  isDefaultConfirmSelection,
  summarizeReceipts,
} from "@/lib/network/funding-model";
import { buildFundingTimeline } from "@/lib/network/funding-timeline";
import type { FundingViewTab, NetworkFundingDataset } from "@/lib/network/funding-types";

const LEADERBOARD_LIMIT = 25;
const SKELETON_STAT_SLOTS = ["stat-1", "stat-2", "stat-3", "stat-4", "stat-5"] as const;
const SKELETON_TAB_SLOTS = ["tab-1", "tab-2", "tab-3", "tab-4", "tab-5"] as const;

/** Co-located Suspense fallback shaped like /funding's stats, tabs, controls, and stage. */
export function FundingExplorerSkeleton() {
  return (
    <NetworkLoadingStage
      controls={
        <div className="network-funding-skeleton-head" aria-hidden>
          <div className="funding-stats">
            {SKELETON_STAT_SLOTS.map((slot) => (
              <Skeleton key={slot} variant="box" className="skeleton-stat" />
            ))}
          </div>
          <div className="network-funding-skeleton-tabs">
            {SKELETON_TAB_SLOTS.map((slot) => (
              <Skeleton key={slot} variant="box" className="network-skeleton-chip" />
            ))}
          </div>
          <div className="network-toolbar">
            <Skeleton variant="box" className="network-skeleton-search" />
            <Skeleton variant="box" className="network-skeleton-scope" />
          </div>
        </div>
      }
    />
  );
}

export function FundingExplorer({ dataset }: { dataset: NetworkFundingDataset }) {
  const decoded = useMemo(() => decodeFundingDataset(dataset), [dataset]);
  const defaultCurrency = decoded.currencies[0] ?? "USD";

  const [state, dispatch] = useReducer(
    fundingExplorerReducer,
    defaultCurrency,
    initialExplorerState,
  );

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const explorerRef = useRef<HTMLDivElement>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
  const isPhone = useIsPhoneViewport();
  const closeOverlays = useCallback(() => setMobileFiltersOpen(false), []);

  const { fullscreen, isMobileFullscreen, toggleFullscreen, exitFullscreen } = useFullscreenOverlay(
    {
      containerRef: explorerRef,
      triggerRef: fullscreenButtonRef,
      isPhone,
      suspendEscape: mobileFiltersOpen,
      onBeforeToggle: closeOverlays,
      onCleanup: closeOverlays,
    },
  );

  // Exit fullscreen automatically if user switches to a non-fullscreen tab or shrinks Projects on mobile.
  const canFullscreen = state.view === "flow" || (state.view === "projects" && !isPhone);
  useEffect(() => {
    if (fullscreen && !canFullscreen) exitFullscreen();
  }, [fullscreen, canFullscreen, exitFullscreen]);

  // Keep the active view tab visible and sync edge-fade overflow flags on mobile.
  useEffect(() => {
    const list = explorerRef.current?.querySelector<HTMLElement>(".network-funding-tablist");
    if (!list) return;
    const syncOverflow = () => {
      const start = list.scrollLeft > 2;
      const end = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
      list.toggleAttribute("data-overflow-start", start);
      list.toggleAttribute("data-overflow-end", end);
    };
    const idx = ["projects", "accounts", "flow", "timeline", "receipts"].indexOf(state.view);
    const active = idx >= 0 ? list.children.item(idx) : null;
    if (active instanceof HTMLElement) {
      active.scrollIntoView({ inline: "nearest", block: "nearest" });
    }
    syncOverflow();
    list.addEventListener("scroll", syncOverflow, { passive: true });
    window.addEventListener("resize", syncOverflow, { passive: true });
    return () => {
      list.removeEventListener("scroll", syncOverflow);
      window.removeEventListener("resize", syncOverflow);
    };
  }, [state.view]);

  // Hydrate URL query parameters once on mount (?view=, ?currency=, ?range=, ?q=, ?project=, ?actor=).
  useEffect(() => {
    dispatch({ type: "hydrate", patch: parseFundingUrlParams(window.location.search, decoded) });
  }, [decoded]);

  useEffect(() => {
    if (!state.hydrated) return;
    const qs = buildFundingUrlQuery(state, defaultCurrency);
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [state, defaultCurrency]);

  const filtered = useMemo(
    () =>
      filterFundingReceipts(decoded, {
        roles: state.roles,
        platforms: state.platforms,
        currency: state.currency,
        range: state.range,
        projectUri: state.projectUri,
        actorKey: state.actorKey,
        query: state.query,
      }),
    [decoded, state],
  );

  const receipts = filtered.inCurrency;
  const summary = useMemo(() => summarizeReceipts(receipts), [receipts]);
  const capped = isActiveFilterTruncated(decoded, state.roles);

  const includeYear = useMemo(() => {
    if (receipts.length === 0) return false;
    const y0 = new Date((receipts[0]?.unixSec ?? 0) * 1000).getUTCFullYear();
    const y1 = new Date((receipts[receipts.length - 1]?.unixSec ?? 0) * 1000).getUTCFullYear();
    return y0 !== y1 || y0 !== new Date().getUTCFullYear();
  }, [receipts]);

  const projectAggs = useMemo(
    () => aggregateByProject(receipts, decoded.projects),
    [receipts, decoded.projects],
  );
  const allFunders = useMemo(
    () =>
      state.view === "accounts" ? aggregateAccounts(receipts, decoded.actorByDid, "from") : [],
    [state.view, receipts, decoded.actorByDid],
  );
  const allRecipients = useMemo(
    () => (state.view === "accounts" ? aggregateAccounts(receipts, decoded.actorByDid, "to") : []),
    [state.view, receipts, decoded.actorByDid],
  );
  const flow = useMemo(
    () => (state.view === "flow" ? computeFundingFlow(receipts, decoded, state.currency) : null),
    [state.view, receipts, decoded, state.currency],
  );
  const timeline = useMemo(
    () => (state.view === "timeline" ? buildFundingTimeline(receipts, state.range) : null),
    [state.view, receipts, state.range],
  );

  const allPlatformDids = useMemo(() => decoded.platforms.map((p) => p.did), [decoded.platforms]);

  const filterBadgeCount =
    (isDefaultConfirmSelection(state.roles, state.platforms) ? 0 : 1) +
    (state.currency !== defaultCurrency ? 1 : 0) +
    (state.range !== "all" ? 1 : 0);

  const renderConfirmedBy = (hideLabel = false) => (
    <ConfirmedByChips
      decoded={decoded}
      roles={state.roles}
      selectedPlatforms={state.platforms}
      roleCounts={filtered.roleCounts}
      platformCounts={filtered.platformCounts}
      shownCount={receipts.length}
      hideLabel={hideLabel}
      onToggleRole={(role) => dispatch({ type: "toggleRole", role })}
      onTogglePlatform={(did) => dispatch({ type: "togglePlatform", did, allPlatformDids })}
      onReset={() => dispatch({ type: "resetConfirm" })}
    />
  );

  const summaryPillText = `${formatCurrency(summary.total, state.currency, { wholeAboveThousand: true })}${capped ? "+" : ""} · ${formatCount(summary.gifts, "receipt", "receipts")}`;

  return (
    <div
      ref={explorerRef}
      className="network-explorer network-funding-explorer"
      data-fullscreen={fullscreen || undefined}
      data-mobile-fullscreen={isMobileFullscreen || undefined}
    >
      {decoded.partialError && !fullscreen && (
        <Banner tone="warning">
          Some funding sources could not be read completely this time, so a few receipts or titles
          may be missing.
        </Banner>
      )}

      {/* Desktop fullscreen compact top bar (hides Tabs & Latest receipts so stage fills 100dvh) */}
      {fullscreen && !isMobileFullscreen && (
        <div className="network-funding-fs-bar">
          <span className="network-funding-fs-summary">
            <strong>{state.view === "flow" ? "Funding flow" : "Funded projects"}</strong>
            <span>{summaryPillText}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={exitFullscreen}>
            <Minimize size={15} aria-hidden />
            Exit full screen
          </Button>
        </div>
      )}

      {!fullscreen && (
        <FundingStatsStrip
          summary={summary}
          currency={state.currency}
          currencies={filtered.currencies}
          otherCurrencies={filtered.otherCurrencies}
          capped={capped}
          unlistedTokenCount={decoded.unlistedTokenCount}
          inKindCount={decoded.inKindCount}
          filterBadgeCount={filterBadgeCount}
          onCurrencyChange={(currency) => dispatch({ type: "setCurrency", currency })}
          onOpenMobileFilters={() => setMobileFiltersOpen(true)}
        />
      )}

      <Tabs
        value={state.view}
        onChange={(next) => dispatch({ type: "setView", view: next as FundingViewTab })}
        className="network-funding-tabs"
      >
        {!fullscreen && (
          <TabList aria-label="Funding views" className="profile-tabs network-funding-tablist">
            <Tab value="projects" className="profile-tab">
              Projects
              <span className="profile-tab-count">{formatCount(projectAggs.length)}</span>
            </Tab>
            <Tab value="accounts" className="profile-tab">
              Accounts
            </Tab>
            <Tab value="flow" className="profile-tab">
              Flow
            </Tab>
            <Tab value="timeline" className="profile-tab">
              Timeline
            </Tab>
            <Tab value="receipts" className="profile-tab">
              Receipts
              <span className="profile-tab-count">{formatCount(receipts.length)}</span>
            </Tab>
          </TabList>
        )}

        {!isMobileFullscreen && (
          <div className="network-controls-stack">
            <FundingToolbar
              decoded={decoded}
              query={state.query}
              range={state.range}
              projectUri={state.projectUri}
              actorKey={state.actorKey}
              onQueryChange={(query) => dispatch({ type: "setQuery", query })}
              onRangeChange={(range) => dispatch({ type: "setRange", range })}
              onClearProject={() => dispatch({ type: "filterProject", uri: null })}
              onClearActor={() => dispatch({ type: "filterActor", key: null })}
            />
            <div className="network-funding-desktop-only">{renderConfirmedBy(false)}</div>
          </div>
        )}

        <TabPanel value="projects" className="network-funding-panel">
          <FundingProjectsView
            projects={projectAggs}
            totalReceipts={receipts.length}
            currency={state.currency}
            selectedUri={state.inspectedProjectUri}
            fullscreen={fullscreen}
            fullscreenButtonRef={fullscreenButtonRef}
            onSelect={(uri) => dispatch({ type: "inspectProject", uri })}
            onViewReceipts={(uri) => {
              exitFullscreen();
              dispatch({ type: "filterProject", uri });
            }}
            onToggleFullscreen={toggleFullscreen}
          />
        </TabPanel>

        <TabPanel value="accounts" className="network-funding-panel">
          <FundingAccountsView
            funders={allFunders.slice(0, LEADERBOARD_LIMIT)}
            totalFunders={allFunders.length}
            recipients={allRecipients.slice(0, LEADERBOARD_LIMIT)}
            totalRecipients={allRecipients.length}
            currency={state.currency}
            onSelectAccount={(key) => dispatch({ type: "filterActor", key })}
          />
        </TabPanel>

        <TabPanel value="flow" className="network-funding-panel">
          <FundingFlowChart
            nodes={flow?.nodes ?? []}
            links={flow?.links ?? []}
            total={flow?.total ?? 0}
            currency={state.currency}
            fullscreen={fullscreen}
            isMobileFullscreen={isMobileFullscreen}
            fullscreenButtonRef={fullscreenButtonRef}
            summaryText={summaryPillText}
            hasActiveFilters={filterBadgeCount > 0}
            onToggleFullscreen={toggleFullscreen}
            onExitFullscreen={exitFullscreen}
            onOpenMobileFilters={() => setMobileFiltersOpen(true)}
            onFilterProject={(uri) => {
              exitFullscreen();
              dispatch({ type: "filterProject", uri });
            }}
          />
        </TabPanel>

        <TabPanel value="timeline" className="network-funding-panel">
          <FundingTimelineChart
            series={timeline ?? { granularity: "day", points: [] }}
            currency={state.currency}
          />
        </TabPanel>

        <TabPanel value="receipts" className="network-funding-panel">
          <FundingLedgerRows
            receipts={receipts.slice(0, state.receiptLimit)}
            decoded={decoded}
            caption="Funding receipts"
            includeYear={includeYear}
            totalCount={receipts.length}
            onLoadMore={() => dispatch({ type: "loadMoreReceipts" })}
          />
        </TabPanel>
      </Tabs>

      {!fullscreen && state.view !== "receipts" && (
        <LatestReceiptsStrip
          receipts={receipts}
          decoded={decoded}
          includeYear={includeYear}
          onViewAll={() => dispatch({ type: "setView", view: "receipts" })}
        />
      )}

      <MobileFiltersDialog
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        currencies={filtered.currencies}
        currency={state.currency}
        onCurrencyChange={(currency) => dispatch({ type: "setCurrency", currency })}
        range={state.range}
        onRangeChange={(range) => dispatch({ type: "setRange", range })}
      >
        {renderConfirmedBy(true)}
      </MobileFiltersDialog>
    </div>
  );
}
