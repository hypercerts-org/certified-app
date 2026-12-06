"use client";

// Interactive Network Funding (/funding) explorer:
// - Live summary stats + multi-currency switcher
// - Provenance ("Confirmed by") filter chips derived dynamically from top recorders
// - 5 views: Projects (squarified treemap + inspector), Funders & Recipients,
//   Flow (3-column Sankey), Timeline (daily bars + cumulative curve), and
//   Receipts (searchable ledger + receipt detail dialog)
// - Full URL state sync (?view=, ?currency=, ?range=, ?q=, ?project=, ?actor=)

import {
  Avatar,
  Banner,
  Button,
  Card,
  Dialog,
  Eyebrow,
  Heading,
  Input,
  Text,
} from "@hypercerts-org/ui-react";
import { ArrowUpRight, Check, ExternalLink, HandCoins, Search, ShieldCheck, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Empty } from "@/components/empty";
import { IntentLink } from "@/components/intent-link";
import {
  FundingSankey,
  FundingSparkline,
  FundingTimeline,
  FundingTreemap,
  formatCurrencyAmount,
} from "@/components/network/funding-charts";
import { formatCount } from "@/lib/format";
import {
  aggregateAccounts,
  aggregateByProject,
  buildFundingTimeline,
  type CompactFundingReceipt,
  computeFundingFlow,
  filterFundingReceipts,
  type FundingActorSummary,
  type FundingProvenance,
  type FundingTimeRange,
  type FundingViewTab,
  type NetworkFundingData,
} from "@/lib/network/funding-model";
import { actorHref } from "@/lib/routes";

const RECEIPT_PAGE_SIZE = 60;

const TIME_RANGES: readonly { value: FundingTimeRange; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "90d", label: "90 days" },
  { value: "30d", label: "30 days" },
];

function actorLinkProps(actor: FundingActorSummary) {
  return {
    did: actor.did,
    handle: actor.handle,
  };
}

function partyLabel(
  kind: "account" | "text" | "anonymous",
  key: string | null,
  actors: Record<string, FundingActorSummary>,
): { label: string; href: string | null; avatarUrl: string | null; isOrg: boolean } {
  if (kind === "anonymous" || !key) {
    return { label: "Anonymous", href: null, avatarUrl: null, isOrg: false };
  }
  if (kind === "account") {
    const actor = actors[key];
    return {
      label: actor?.displayName ?? `${key.slice(0, 12)}…`,
      href: actor ? actorHref(actorLinkProps(actor)) : actorHref(key),
      avatarUrl: actor?.avatarUrl ?? null,
      isOrg: Boolean(actor?.isOrganization),
    };
  }
  const short = key.length > 18 ? `${key.slice(0, 8)}…${key.slice(-6)}` : key;
  return { label: short, href: null, avatarUrl: null, isOrg: false };
}

export function FundingExplorer({ data }: { data: NetworkFundingData }) {
  const defaultCurrency = data.currencies[0]?.currency ?? "USD";

  const [view, setView] = useState<FundingViewTab>("projects");
  const [roles, setRoles] = useState<Set<FundingProvenance>>(
    () => new Set(["platform", "funder", "recipient"]),
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(() => new Set());
  const [currency, setCurrency] = useState<string>(defaultCurrency);
  const [range, setRange] = useState<FundingTimeRange>("all");
  const [query, setQuery] = useState("");
  const [projectUri, setProjectUri] = useState<string | null>(null);
  const [actorDid, setActorDid] = useState<string | null>(null);
  const [inspectedProjectUri, setInspectedProjectUri] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<CompactFundingReceipt | null>(null);
  const [receiptLimit, setReceiptLimit] = useState(RECEIPT_PAGE_SIZE);
  const [hydratedUrl, setHydratedUrl] = useState(false);

  // Hydrate deep-linked URL state once on mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    if (
      v === "projects" ||
      v === "funders" ||
      v === "flow" ||
      v === "timeline" ||
      v === "receipts"
    ) {
      setView(v);
    }
    const cur = params.get("currency")?.toUpperCase();
    if (cur && (cur === "ALL" || data.currencies.some((c) => c.currency === cur))) {
      setCurrency(cur);
    }
    const r = params.get("range");
    if (r === "all" || r === "90d" || r === "30d") setRange(r);
    const q = params.get("q");
    if (q) setQuery(q);
    const proj = params.get("project");
    if (proj) {
      setProjectUri(proj);
      setInspectedProjectUri(proj);
      if (!v) setView("receipts");
    }
    const actor = params.get("actor");
    if (actor) {
      setActorDid(actor);
      if (!v) setView("receipts");
    }
    setHydratedUrl(true);
  }, [data.currencies]);

  useEffect(() => {
    if (!hydratedUrl) return;
    const params = new URLSearchParams();
    if (view !== "projects") params.set("view", view);
    if (currency !== defaultCurrency) params.set("currency", currency);
    if (range !== "all") params.set("range", range);
    if (query.trim()) params.set("q", query.trim());
    if (projectUri) params.set("project", projectUri);
    if (actorDid) params.set("actor", actorDid);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [hydratedUrl, view, currency, defaultCurrency, range, query, projectUri, actorDid]);

  const provenanceCounts = useMemo(() => {
    let platform = 0;
    let funder = 0;
    let recipient = 0;
    for (const r of data.receipts) {
      if (r.provenance === "platform") platform++;
      else if (r.provenance === "funder") funder++;
      else recipient++;
    }
    return { platform, funder, recipient };
  }, [data.receipts]);

  const filtered = useMemo(
    () =>
      filterFundingReceipts(data, {
        roles,
        platforms: selectedPlatforms,
        currency,
        range,
        projectUri,
        actorDid,
        query,
      }),
    [data, roles, selectedPlatforms, currency, range, projectUri, actorDid, query],
  );

  const receipts = filtered.inCurrency;

  const stats = useMemo(() => {
    let total = 0;
    let anonymousGifts = 0;
    const donors = new Set<string>();
    const fundedProjects = new Set<string>();
    for (const r of receipts) {
      if (r.value !== null) total += r.value;
      if (r.fromKind === "anonymous") anonymousGifts += 1;
      else if (r.fromKey) donors.add(r.fromKey);
      if (r.forUri) fundedProjects.add(r.forUri);
    }
    return {
      total,
      gifts: receipts.length,
      projects: fundedProjects.size,
      namedDonors: donors.size,
      anonymousGifts,
    };
  }, [receipts]);

  const projectAggs = useMemo(
    () => aggregateByProject(receipts, data.projects),
    [receipts, data.projects],
  );

  const activeProjectAgg = useMemo(() => {
    if (projectAggs.length === 0) return null;
    if (inspectedProjectUri) {
      const hit = projectAggs.find((p) => p.uri === inspectedProjectUri);
      if (hit) return hit;
    }
    return projectAggs[0];
  }, [projectAggs, inspectedProjectUri]);

  const topFunders = useMemo(
    () => aggregateAccounts(receipts, data.actors, "from").slice(0, 25),
    [receipts, data.actors],
  );
  const topRecipients = useMemo(
    () => aggregateAccounts(receipts, data.actors, "to").slice(0, 25),
    [receipts, data.actors],
  );

  const flow = useMemo(
    () => (view === "flow" ? computeFundingFlow(receipts, data.actors, data.projects) : null),
    [view, receipts, data.actors, data.projects],
  );

  const timeline = useMemo(
    () => (view === "timeline" ? buildFundingTimeline(receipts) : []),
    [view, receipts],
  );

  const toggleRole = (role: FundingProvenance) => {
    setRoles((prev) => {
      const next = new Set(prev);
      if (next.has(role)) {
        if (next.size <= 1) return prev;
        next.delete(role);
      } else {
        next.add(role);
      }
      return next;
    });
  };

  const togglePlatform = (did: string) => {
    setRoles((prev) => {
      const next = new Set(prev);
      next.add("platform");
      return next;
    });
    setSelectedPlatforms((prev) => {
      const next = new Set(prev);
      if (next.has(did)) next.delete(did);
      else next.add(did);
      return next;
    });
  };

  const openProjectReceipts = (uri: string) => {
    setProjectUri(uri);
    setReceiptLimit(RECEIPT_PAGE_SIZE);
    setView("receipts");
  };

  const openActorReceipts = (did: string) => {
    setActorDid(did);
    setReceiptLimit(RECEIPT_PAGE_SIZE);
    setView("receipts");
  };

  const visibleReceipts = receipts.slice(0, receiptLimit);

  return (
    <div className="network-explorer">
      {data.truncated && (
        <Banner tone="info">
          Showing the most recent {formatCount(data.receipts.length)} funding receipts indexed
          across the network.
        </Banner>
      )}

      {/* Summary stats strip */}
      <dl className="network-stats-strip" aria-label="Funding summary">
        <div className="network-stat">
          <dt>Received ({currency})</dt>
          <dd>{formatCurrencyAmount(stats.total, currency)}</dd>
        </div>
        <div className="network-stat">
          <dt>Receipts</dt>
          <dd>{formatCount(stats.gifts)}</dd>
        </div>
        <div className="network-stat">
          <dt>Funded projects</dt>
          <dd>{formatCount(stats.projects)}</dd>
        </div>
        <div className="network-stat">
          <dt>Named funders</dt>
          <dd>{formatCount(stats.namedDonors)}</dd>
        </div>
        <div className="network-stat">
          <dt>Anonymous gifts</dt>
          <dd>{formatCount(stats.anonymousGifts)}</dd>
        </div>
      </dl>

      {/* Multi-currency notice / switcher */}
      {data.currencies.length > 1 && (
        <div className="network-currency-bar">
          <Eyebrow as="span">Currency</Eyebrow>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
          <div className="network-chip-bar" role="group" aria-label="Filter by currency">
            {data.currencies.slice(0, 8).map((c) => (
              <button
                key={c.currency}
                type="button"
                className="network-filter-chip"
                aria-pressed={currency === c.currency}
                onClick={() => setCurrency(c.currency)}
              >
                {c.currency} ({formatCount(c.count)})
              </button>
            ))}
          </div>
          {filtered.otherCurrencies.length > 0 && (
            <Text size="body-sm" tone="muted">
              Other currencies not shown in totals:{" "}
              {filtered.otherCurrencies
                .slice(0, 4)
                .map((c) => `${formatCurrencyAmount(c.total, c.currency)} (${c.count})`)
                .join(", ")}
            </Text>
          )}
        </div>
      )}

      {/* Provenance ("Recorded / confirmed by") filter strip */}
      <div className="network-provenance-bar">
        <div className="network-provenance-head">
          <ShieldCheck size={15} aria-hidden />
          <Eyebrow as="span">Recorded by</Eyebrow>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
        <div className="network-chip-bar" role="group" aria-label="Receipt provenance filters">
          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={roles.has("platform") && selectedPlatforms.size === 0}
            onClick={() => {
              if (selectedPlatforms.size > 0) {
                setSelectedPlatforms(new Set());
                setRoles((prev) => new Set([...prev, "platform"]));
              } else {
                toggleRole("platform");
              }
            }}
          >
            <span className="network-swatch network-swatch-terracotta" aria-hidden />
            <span>All platforms ({formatCount(provenanceCounts.platform)})</span>
            {roles.has("platform") && selectedPlatforms.size === 0 && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>

          {data.topPlatforms.map((plat) => {
            const actor = data.actors[plat.did];
            const active = roles.has("platform") && selectedPlatforms.has(plat.did);
            return (
              <button
                key={plat.did}
                type="button"
                className="network-filter-chip"
                aria-pressed={active}
                onClick={() => togglePlatform(plat.did)}
              >
                <span>
                  {actor?.displayName ?? plat.did.slice(0, 12)} ({formatCount(plat.count)})
                </span>
                {active && (
                  <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
                )}
              </button>
            );
          })}

          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={roles.has("funder")}
            onClick={() => toggleRole("funder")}
          >
            <span className="network-swatch network-swatch-mineral" aria-hidden />
            <span>Funder recorded ({formatCount(provenanceCounts.funder)})</span>
            {roles.has("funder") && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="network-filter-chip"
            aria-pressed={roles.has("recipient")}
            onClick={() => toggleRole("recipient")}
          >
            <span className="network-swatch network-swatch-pine" aria-hidden />
            <span>Recipient recorded ({formatCount(provenanceCounts.recipient)})</span>
            {roles.has("recipient") && (
              <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
            )}
          </button>
        </div>
      </div>

      {/* Tier-1 view tabs */}
      <div className="profile-tabs network-view-tabs" role="tablist" aria-label="Funding views">
        {(
          [
            { id: "projects", label: "Projects", count: projectAggs.length },
            { id: "funders", label: "Funders & Recipients", count: topFunders.length },
            { id: "flow", label: "Flow", count: null },
            { id: "timeline", label: "Timeline", count: null },
            { id: "receipts", label: "Receipts", count: receipts.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={view === tab.id}
            className="profile-tab"
            onClick={() => setView(tab.id)}
          >
            {tab.label}
            {tab.count !== null && (
              <span className="profile-tab-count">{formatCount(tab.count)}</span>
            )}
          </button>
        ))}
      </div>

      {/* Search + Date range + Active entity filter pills */}
      <div className="network-toolbar">
        <div className="network-search-wrap">
          <Search size={15} className="network-search-icon" aria-hidden />
          <Input
            type="search"
            value={query}
            placeholder="Search projects, funders, recipients, or notes…"
            aria-label="Search funding receipts"
            className="network-search-input"
            onChange={(e) => {
              setQuery(e.target.value);
              setReceiptLimit(RECEIPT_PAGE_SIZE);
            }}
          />
        </div>

        <div className="network-toolbar-controls">
          {projectUri && (
            <button
              type="button"
              className="network-active-pill"
              onClick={() => setProjectUri(null)}
            >
              Project: {data.projects[projectUri]?.title ?? "Selected"}
              <X size={13} aria-hidden />
            </button>
          )}
          {actorDid && (
            <button type="button" className="network-active-pill" onClick={() => setActorDid(null)}>
              Account: {data.actors[actorDid]?.displayName ?? actorDid.slice(0, 12)}
              <X size={13} aria-hidden />
            </button>
          )}

          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
          <div className="work-filter-switch" role="group" aria-label="Time range">
            {TIME_RANGES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="work-filter-option"
                aria-pressed={range === opt.value}
                onClick={() => setRange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty guard */}
      {receipts.length === 0 ? (
        <Card variant="panel" className="network-empty-card">
          <Empty
            icon={HandCoins}
            title="No funding receipts match these filters"
            description="Try expanding the time range, switching currency, or enabling more recorders."
          />
        </Card>
      ) : (
        <>
          {/* VIEW 1: Projects Mosaic + Inspector */}
          {view === "projects" && (
            <div className="network-split">
              <Card variant="panel" className="network-canvas-card network-treemap-card">
                {projectAggs.length === 0 ? (
                  <div className="network-empty-stage">
                    <Empty
                      icon={HandCoins}
                      title="No project-linked receipts in this view"
                      description="These receipts were recorded directly to accounts without a linked project. Check the Funders & Recipients or Receipts tabs."
                    />
                  </div>
                ) : (
                  <FundingTreemap
                    projects={projectAggs}
                    currency={currency}
                    selectedUri={activeProjectAgg?.uri ?? null}
                    onSelect={setInspectedProjectUri}
                  />
                )}
              </Card>

              <aside className="network-side-panel" aria-label="Selected project funding">
                {activeProjectAgg && (
                  <Card variant="panel" className="network-inspector-card">
                    <Eyebrow as="p">Selected project</Eyebrow>
                    <Heading level={2} size="heading">
                      {activeProjectAgg.title}
                    </Heading>
                    <dl className="network-inspector-metrics">
                      <div>
                        <dt>Total</dt>
                        <dd>{formatCurrencyAmount(activeProjectAgg.total, currency)}</dd>
                      </div>
                      <div>
                        <dt>Receipts</dt>
                        <dd>{formatCount(activeProjectAgg.gifts)}</dd>
                      </div>
                      <div>
                        <dt>Named</dt>
                        <dd>{formatCount(activeProjectAgg.namedDonors)}</dd>
                      </div>
                    </dl>
                    {activeProjectAgg.gifts > 0 && (
                      <Text size="body-sm" tone="muted">
                        {Math.round(
                          (activeProjectAgg.anonymousGifts / activeProjectAgg.gifts) * 100,
                        )}
                        % anonymous gifts
                      </Text>
                    )}
                    <FundingSparkline values={activeProjectAgg.sparkline} />
                    <div className="network-inspector-actions">
                      {activeProjectAgg.href !== "#" && (
                        <IntentLink
                          href={activeProjectAgg.href}
                          className="network-action-link network-action-primary"
                        >
                          Open project
                          <ArrowUpRight size={14} aria-hidden />
                        </IntentLink>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openProjectReceipts(activeProjectAgg.uri)}
                      >
                        Its receipts
                      </Button>
                    </div>
                  </Card>
                )}

                {projectAggs.length > 0 && (
                  <Card variant="panel" className="network-inspector-card network-list-panel">
                    <Eyebrow as="p">
                      All funded projects ({formatCount(projectAggs.length)})
                    </Eyebrow>
                    <ol className="network-leaderboard-list">
                      {projectAggs.slice(0, 40).map((p) => (
                        <li key={p.uri}>
                          <button
                            type="button"
                            className="network-leaderboard-row"
                            data-selected={activeProjectAgg?.uri === p.uri || undefined}
                            onClick={() => setInspectedProjectUri(p.uri)}
                          >
                            <span className="network-leaderboard-name">{p.title}</span>
                            <span className="network-leaderboard-count">
                              {formatCurrencyAmount(p.total, currency)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </Card>
                )}
              </aside>
            </div>
          )}

          {/* VIEW 2: Funders & Recipients Leaderboards */}
          {view === "funders" && (
            <div className="network-two-col">
              <Card variant="panel" className="network-inspector-card">
                <div className="network-list-panel-head">
                  <Heading level={2} size="heading">
                    Top named funders
                  </Heading>
                  <Text size="body-sm" tone="muted">
                    {formatCount(stats.namedDonors)} total
                  </Text>
                </div>
                {topFunders.length === 0 ? (
                  <Text size="body-sm" tone="muted">
                    All receipts in this view are anonymous.
                  </Text>
                ) : (
                  <ol className="network-rank-list">
                    {topFunders.map((entry) => (
                      <li key={entry.key} className="network-rank-row">
                        <div className="network-rank-identity">
                          <Avatar src={entry.avatarUrl ?? undefined} name={entry.label} size="sm" />
                          <div className="network-rank-copy">
                            {entry.isAccount ? (
                              <IntentLink
                                href={actorHref({ did: entry.key, handle: entry.handle })}
                                className="network-rank-link"
                              >
                                {entry.label}
                              </IntentLink>
                            ) : (
                              <span className="network-rank-name">{entry.label}</span>
                            )}
                            <span className="network-rank-meta">
                              {formatCount(entry.gifts)}{" "}
                              {entry.gifts === 1 ? "receipt" : "receipts"}
                              {entry.projectCount > 0
                                ? ` · ${entry.projectCount} ${entry.projectCount === 1 ? "project" : "projects"}`
                                : ""}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="network-rank-amount-btn"
                          title="Filter receipts by this funder"
                          onClick={() => openActorReceipts(entry.key)}
                        >
                          {formatCurrencyAmount(entry.total, currency)}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>

              <Card variant="panel" className="network-inspector-card">
                <div className="network-list-panel-head">
                  <Heading level={2} size="heading">
                    Top recipients
                  </Heading>
                  <Text size="body-sm" tone="muted">
                    {formatCount(topRecipients.length)} shown
                  </Text>
                </div>
                {topRecipients.length === 0 ? (
                  <Text size="body-sm" tone="muted">
                    No named recipients in this view.
                  </Text>
                ) : (
                  <ol className="network-rank-list">
                    {topRecipients.map((entry) => (
                      <li key={entry.key} className="network-rank-row">
                        <div className="network-rank-identity">
                          <Avatar src={entry.avatarUrl ?? undefined} name={entry.label} size="sm" />
                          <div className="network-rank-copy">
                            {entry.isAccount ? (
                              <IntentLink
                                href={actorHref({ did: entry.key, handle: entry.handle })}
                                className="network-rank-link"
                              >
                                {entry.label}
                              </IntentLink>
                            ) : (
                              <span className="network-rank-name">{entry.label}</span>
                            )}
                            <span className="network-rank-meta">
                              {formatCount(entry.gifts)}{" "}
                              {entry.gifts === 1 ? "receipt" : "receipts"}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="network-rank-amount-btn"
                          title="Filter receipts by this recipient"
                          onClick={() => openActorReceipts(entry.key)}
                        >
                          {formatCurrencyAmount(entry.total, currency)}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </div>
          )}

          {/* VIEW 3: 3-Column Sankey Flow */}
          {view === "flow" && (
            <Card variant="panel" className="network-chart-card">
              <div className="network-chart-head">
                <Heading level={2} size="heading">
                  Funding flow
                </Heading>
                <Text size="body-sm" tone="muted">
                  From gift size through who recorded the receipt to top funded destinations. Hover
                  any band to trace its paths.
                </Text>
              </div>
              {flow && flow.nodes.length > 0 ? (
                <FundingSankey
                  nodes={flow.nodes}
                  links={flow.links}
                  total={flow.total}
                  currency={currency}
                />
              ) : (
                <Text size="body-sm" tone="muted">
                  Not enough valued receipts to build a flow diagram.
                </Text>
              )}
            </Card>
          )}

          {/* VIEW 4: Timeline */}
          {view === "timeline" && (
            <Card variant="panel" className="network-chart-card">
              <div className="network-chart-head">
                <Heading level={2} size="heading">
                  Funding over time
                </Heading>
                <Text size="body-sm" tone="muted">
                  Daily receipt volume (bars) and cumulative total (line) in {currency}.
                </Text>
              </div>
              <FundingTimeline points={timeline} currency={currency} />
            </Card>
          )}

          {/* VIEW 5: Searchable Receipts Register */}
          {view === "receipts" && (
            <Card variant="panel" className="network-ledger-card">
              <div className="network-ledger-scroll">
                <table className="network-ledger-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Amount</th>
                      <th>From</th>
                      <th>To / Project</th>
                      <th>Recorded by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleReceipts.map((r) => {
                      const from = partyLabel(r.fromKind, r.fromKey, data.actors);
                      const to = partyLabel(r.toKind, r.toKey, data.actors);
                      const proj = r.forUri ? data.projects[r.forUri] : null;
                      const recorder = data.actors[r.recorderDid];
                      return (
                        <tr
                          key={r.uri}
                          className="network-ledger-row"
                          onClick={() => setSelectedReceipt(r)}
                        >
                          <td className="network-ledger-date">{r.stamp ?? r.date ?? "–"}</td>
                          <td className="network-ledger-amount">
                            {r.amount ??
                              (r.value !== null
                                ? formatCurrencyAmount(r.value, r.currency ?? currency)
                                : "–")}
                          </td>
                          <td>{from.label}</td>
                          <td>
                            <span className="network-ledger-target">
                              {proj ? proj.title : to.label}
                            </span>
                            {proj && <span className="network-ledger-sub"> · {to.label}</span>}
                          </td>
                          <td>
                            <span className="network-provenance-tag" data-kind={r.provenance}>
                              {recorder?.displayName ?? r.recorderDid.slice(0, 12)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {receipts.length > receiptLimit && (
                <div className="network-ledger-foot">
                  <Text size="body-sm" tone="muted">
                    Showing {formatCount(visibleReceipts.length)} of {formatCount(receipts.length)}{" "}
                    receipts
                  </Text>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setReceiptLimit((n) => n + RECEIPT_PAGE_SIZE)}
                  >
                    Load more
                  </Button>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {/* Receipt detail modal */}
      <Dialog
        open={selectedReceipt !== null}
        onClose={() => setSelectedReceipt(null)}
        title="Funding receipt"
      >
        {selectedReceipt &&
          (() => {
            const from = partyLabel(selectedReceipt.fromKind, selectedReceipt.fromKey, data.actors);
            const to = partyLabel(selectedReceipt.toKind, selectedReceipt.toKey, data.actors);
            const proj = selectedReceipt.forUri ? data.projects[selectedReceipt.forUri] : null;
            const recorder = data.actors[selectedReceipt.recorderDid];
            return (
              <div className="network-receipt-dialog">
                <div className="network-receipt-hero">
                  <span className="network-receipt-amount">
                    {selectedReceipt.amount ??
                      (selectedReceipt.value !== null
                        ? formatCurrencyAmount(
                            selectedReceipt.value,
                            selectedReceipt.currency ?? currency,
                          )
                        : "Undisclosed amount")}
                  </span>
                  {selectedReceipt.date && (
                    <Text size="body-sm" tone="muted">
                      {selectedReceipt.date}
                    </Text>
                  )}
                </div>

                <dl className="network-receipt-fields">
                  <div>
                    <dt>From</dt>
                    <dd>
                      {from.href ? (
                        <IntentLink href={from.href}>{from.label}</IntentLink>
                      ) : (
                        from.label
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>To</dt>
                    <dd>
                      {to.href ? <IntentLink href={to.href}>{to.label}</IntentLink> : to.label}
                    </dd>
                  </div>
                  {proj && (
                    <div>
                      <dt>Project</dt>
                      <dd>
                        <IntentLink href={proj.href}>{proj.title}</IntentLink>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Recorded by</dt>
                    <dd>
                      <IntentLink
                        href={
                          recorder
                            ? actorHref(actorLinkProps(recorder))
                            : actorHref(selectedReceipt.recorderDid)
                        }
                      >
                        {recorder?.displayName ?? selectedReceipt.recorderDid}
                      </IntentLink>{" "}
                      <span
                        className="network-provenance-tag"
                        data-kind={selectedReceipt.provenance}
                      >
                        {selectedReceipt.provenance === "platform"
                          ? "Third-party"
                          : selectedReceipt.provenance === "funder"
                            ? "Funder"
                            : "Recipient"}
                      </span>
                    </dd>
                  </div>
                  {selectedReceipt.network && (
                    <div>
                      <dt>Network</dt>
                      <dd>{selectedReceipt.network}</dd>
                    </div>
                  )}
                  {selectedReceipt.txShort && (
                    <div>
                      <dt>Transaction</dt>
                      <dd>
                        {selectedReceipt.txHref ? (
                          <a
                            href={selectedReceipt.txHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="network-tx-link"
                          >
                            {selectedReceipt.txShort}
                            <ExternalLink size={12} aria-hidden />
                          </a>
                        ) : (
                          selectedReceipt.txShort
                        )}
                      </dd>
                    </div>
                  )}
                  {selectedReceipt.notes && (
                    <div>
                      <dt>Note</dt>
                      <dd>{selectedReceipt.notes}</dd>
                    </div>
                  )}
                </dl>
              </div>
            );
          })()}
      </Dialog>
    </div>
  );
}
