"use client";

// Interactive Network Graph (/graph) explorer: stats strip, account search,
// trusted-evaluator scope & badge-kind filters, layout switcher, clickable
// leaderboards, and a full named-neighbor + edge detail inspector synced to URL.

import { Avatar, Banner, Card, Eyebrow, Heading, Input, Text } from "@hypercerts-org/ui-react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Loader2,
  Network,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Empty } from "@/components/empty";
import { IntentLink } from "@/components/intent-link";
import { GraphCanvas } from "@/components/network/graph-canvas";
import { formatCount } from "@/lib/format";
import type { NetworkGraphKindSlice } from "@/lib/hypercerts/queries";
import {
  filterNetworkGraph,
  GRAPH_BADGE_KINDS,
  type GraphBadgeKind,
  type GraphEdge,
  type GraphLayoutMode,
  type GraphNode,
  type GraphScopeMode,
  type NetworkGraphData,
  pairKey,
} from "@/lib/network/graph-model";
import { actorHref, badgeHref } from "@/lib/routes";

const DEFAULT_KINDS: readonly GraphBadgeKind[] = ["endorsement", "award"];

const KIND_META: Record<GraphBadgeKind, { label: string; toneClass: string; dashed?: boolean }> = {
  endorsement: { label: "Endorsements", toneClass: "network-swatch-indigo" },
  award: { label: "Awards", toneClass: "network-swatch-mineral" },
  recognition: { label: "Recognitions", toneClass: "network-swatch-pine" },
  certification: { label: "Certifications", toneClass: "network-swatch-ochre" },
  participation: { label: "Participation", toneClass: "network-swatch-muted", dashed: true },
};

const LAYOUT_OPTIONS: readonly { value: GraphLayoutMode; label: string }[] = [
  { value: "network", label: "Network" },
  { value: "radial", label: "Radial" },
  { value: "spread", label: "Spread" },
];

function badgeHrefFromUri(uri: string): string | null {
  const parts = uri.slice("at://".length).split("/");
  if (parts.length !== 3 || !parts[0] || !parts[2]) return null;
  return badgeHref({ ownerDid: parts[0], rkey: parts[2] });
}

function nodeAvatarProps(node: GraphNode) {
  return {
    src: node.avatarUrl ?? undefined,
    name: node.displayName,
    shape: (node.isOrganization ? "square" : "circle") as "square" | "circle",
  };
}

export function GraphExplorer({ data: initialData }: { data: NetworkGraphData }) {
  const [data, setData] = useState<NetworkGraphData>(initialData);
  const [loadingKinds, setLoadingKinds] = useState<Set<GraphBadgeKind>>(() => new Set());
  const inFlightRef = useRef<Set<GraphBadgeKind>>(new Set());

  const hasTrusted = data.trustedDids.length > 0;

  const [scope, setScope] = useState<GraphScopeMode>(hasTrusted ? "trusted" : "everyone");
  const [kinds, setKinds] = useState<Set<GraphBadgeKind>>(() => new Set(DEFAULT_KINDS));
  const kindsRef = useRef(kinds);
  kindsRef.current = kinds;
  const [layout, setLayout] = useState<GraphLayoutMode>("network");
  const [mutualOnly, setMutualOnly] = useState(false);
  const [selectedDid, setSelectedDid] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [hydratedUrl, setHydratedUrl] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const splitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFsChange = () => {
      const target = splitRef.current;
      setFullscreen(Boolean(target && document.fullscreenElement === target));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        setFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const target = splitRef.current;
    if (!target) return;
    if (document.fullscreenElement === target) {
      void document.exitFullscreen().catch(() => setFullscreen(false));
      return;
    }
    if (fullscreen) {
      setFullscreen(false);
      return;
    }
    if (typeof target.requestFullscreen === "function") {
      void target.requestFullscreen().catch(() => {
        // Fallback to fixed viewport overlay when native fullscreen is blocked.
        setFullscreen(true);
      });
    } else {
      setFullscreen(true);
    }
  }, [fullscreen]);

  const ensureKindLoaded = useCallback((kind: GraphBadgeKind) => {
    if (kind !== "participation" && kind !== "certification") return;
    if (inFlightRef.current.has(kind)) return;
    inFlightRef.current.add(kind);
    setLoadingKinds((prev) => new Set([...prev, kind]));

    void fetch(`/api/network-graph?kind=${encodeURIComponent(kind)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as NetworkGraphKindSlice;
      })
      .then((slice) => {
        setData((prev) => {
          if (prev.loadedKinds.includes(slice.kind)) return prev;
          const nodeMap = new Map(prev.nodes.map((n) => [n.did, n]));
          for (const n of slice.nodes) {
            const existing = nodeMap.get(n.did);
            if (!existing) {
              nodeMap.set(n.did, n);
            } else if (!existing.handle && n.handle) {
              nodeMap.set(n.did, { ...existing, handle: n.handle });
            }
          }
          const seenUris = new Set(prev.edges.map((e) => e.uri));
          const mergedEdges = [...prev.edges];
          for (const e of slice.edges) {
            if (!seenUris.has(e.uri)) mergedEdges.push(e);
          }
          return {
            ...prev,
            nodes: [...nodeMap.values()],
            edges: mergedEdges,
            loadedKinds: [...prev.loadedKinds, slice.kind],
            truncatedKinds: slice.truncated
              ? [...new Set([...prev.truncatedKinds, slice.kind])]
              : prev.truncatedKinds,
          };
        });
      })
      .catch(() => {
        // Only surface an error toast when the user actually toggled this kind on.
        if (kindsRef.current.has(kind)) {
          toast.error(`Couldn't load ${KIND_META[kind].label.toLowerCase()} right now.`);
        }
      })
      .finally(() => {
        inFlightRef.current.delete(kind);
        setLoadingKinds((prev) => {
          const next = new Set(prev);
          next.delete(kind);
          return next;
        });
      });
  }, []);

  // Automatically fetch any on-demand kind whenever it becomes active.
  useEffect(() => {
    for (const kind of kinds) {
      if (!data.loadedKinds.includes(kind)) {
        ensureKindLoaded(kind);
      }
    }
  }, [kinds, data.loadedKinds, ensureKindLoaded]);

  // Quietly warm up participation & certification in the background right after
  // initial render so toggling them on later is instant.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const kind of ["participation", "certification"] as const) {
        if (!initialData.loadedKinds.includes(kind)) {
          ensureKindLoaded(kind);
        }
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [initialData.loadedKinds, ensureKindLoaded]);

  // Hydrate deep-linked URL state once on mount (?focus=, ?scope=, ?kinds=, ?layout=, ?mutual=1).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawScope = params.get("scope");
    if (rawScope === "everyone" || (rawScope === "trusted" && hasTrusted)) {
      setScope(rawScope);
    }
    const rawLayout = params.get("layout");
    if (rawLayout === "network" || rawLayout === "radial" || rawLayout === "spread") {
      setLayout(rawLayout);
    }
    const rawKinds = params.get("kinds");
    if (rawKinds) {
      const parsed = rawKinds
        .split(",")
        .filter((k): k is GraphBadgeKind => (GRAPH_BADGE_KINDS as readonly string[]).includes(k));
      if (parsed.length > 0) setKinds(new Set(parsed));
    }
    if (params.get("mutual") === "1") setMutualOnly(true);
    const focus = params.get("focus");
    if (focus) {
      setSelectedDid(focus);
      setFocusNonce((n) => n + 1);
    }
    setHydratedUrl(true);
  }, [hasTrusted]);

  // Sync URL cleanly without triggering Next.js server re-fetches.
  useEffect(() => {
    if (!hydratedUrl) return;
    const params = new URLSearchParams();
    const defaultScope: GraphScopeMode = hasTrusted ? "trusted" : "everyone";
    if (scope !== defaultScope) params.set("scope", scope);
    if (layout !== "network") params.set("layout", layout);
    const sortedKinds = [...kinds].sort().join(",");
    const defaultKindsStr = [...DEFAULT_KINDS].sort().join(",");
    if (sortedKinds !== defaultKindsStr) params.set("kinds", sortedKinds);
    if (mutualOnly) params.set("mutual", "1");
    if (selectedDid) params.set("focus", selectedDid);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [hydratedUrl, scope, layout, kinds, mutualOnly, selectedDid, hasTrusted]);

  const filtered = useMemo(
    () => filterNetworkGraph(data, { scope, kinds, mutualOnly }),
    [data, scope, kinds, mutualOnly],
  );

  const nodeByDid = useMemo(
    () => new Map(filtered.nodes.map((node) => [node.did, node])),
    [filtered.nodes],
  );

  const focusNode = useCallback((did: string) => {
    setSelectedEdge(null);
    setSelectedDid(did);
    setFocusNonce((n) => n + 1);
    setSearch("");
    setSearchOpen(false);
  }, []);

  const toggleKind = (kind: GraphBadgeKind) => {
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        if (next.size <= 1) return prev; // keep at least one edge kind active
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return filtered.nodes
      .filter(
        (node) =>
          node.displayName.toLowerCase().includes(q) ||
          (node.handle?.toLowerCase().includes(q) ?? false) ||
          node.did.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [filtered.nodes, search]);

  // Selected node's grouped connections (with full names, not capped avatar-only grids).
  const selectedDetails = useMemo(() => {
    if (!selectedDid) return null;
    const node = nodeByDid.get(selectedDid);
    if (!node) return null;
    const metric = filtered.metrics.get(selectedDid);
    const outgoing = filtered.edges.filter((e) => e.issuerDid === selectedDid);
    const incoming = filtered.edges.filter((e) => e.subjectDid === selectedDid);
    const mutualDids = new Set<string>();
    for (const e of outgoing) {
      if (filtered.mutualPairs.has(pairKey(e.issuerDid, e.subjectDid))) {
        mutualDids.add(e.subjectDid);
      }
    }
    return { node, metric, outgoing, incoming, mutualDids };
  }, [selectedDid, nodeByDid, filtered]);

  const activeEdge =
    selectedEdge && filtered.edges.some((e) => e.uri === selectedEdge.uri) ? selectedEdge : null;

  const activeTruncatedKinds = data.truncatedKinds.filter((kind) => kinds.has(kind));

  return (
    <div className="network-explorer">
      {activeTruncatedKinds.length > 0 && (
        <Banner tone="info">
          Showing the most recent{" "}
          {activeTruncatedKinds.map((k) => KIND_META[k].label.toLowerCase()).join(", ")} (all
          endorsements are included).
        </Banner>
      )}

      {/* Live summary stats strip */}
      <dl className="network-stats-strip" aria-label="Graph summary">
        <div className="network-stat">
          <dt>Endorsements</dt>
          <dd>{formatCount(filtered.stats.endorsements)}</dd>
        </div>
        <div className="network-stat">
          <dt>Other badges</dt>
          <dd>{formatCount(filtered.stats.otherBadges)}</dd>
        </div>
        <div className="network-stat">
          <dt>Accounts</dt>
          <dd>{formatCount(filtered.stats.accounts)}</dd>
        </div>
        <div className="network-stat">
          <dt>Mutual pairs</dt>
          <dd>{formatCount(filtered.stats.mutualPairs)}</dd>
        </div>
        <div className="network-stat">
          <dt>Reciprocity</dt>
          <dd>{filtered.stats.reciprocityPct}%</dd>
        </div>
      </dl>

      {/* Top filter bar: search + scope + layout */}
      <div className="network-toolbar">
        <div className="network-search-wrap">
          <Search size={15} className="network-search-icon" aria-hidden />
          <Input
            type="search"
            value={search}
            placeholder="Find account…"
            aria-label="Find account in graph"
            className="network-search-input"
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchOpen(true);
            }}
          />
          {searchOpen && searchMatches.length > 0 && (
            <ul className="network-search-results" aria-label="Matching accounts">
              {searchMatches.map((node) => (
                <li key={node.did}>
                  <button
                    type="button"
                    className="network-search-option"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      focusNode(node.did);
                    }}
                  >
                    <Avatar {...nodeAvatarProps(node)} size="sm" />
                    <span className="network-search-option-copy">
                      <span className="network-search-option-name">{node.displayName}</span>
                      {node.handle && (
                        <span className="network-search-option-handle">@{node.handle}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="network-toolbar-controls">
          {hasTrusted && (
            /* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */
            <div className="work-filter-switch" role="group" aria-label="Network scope">
              <button
                type="button"
                className="work-filter-option"
                aria-pressed={scope === "trusted"}
                onClick={() => setScope("trusted")}
              >
                Trusted evaluators
              </button>
              <button
                type="button"
                className="work-filter-option"
                aria-pressed={scope === "everyone"}
                onClick={() => setScope("everyone")}
              >
                Everyone
              </button>
            </div>
          )}

          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
          <div className="work-filter-switch" role="group" aria-label="Graph layout">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="work-filter-option"
                aria-pressed={layout === opt.value}
                onClick={() => setLayout(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Edge-kind filter chips */}
      {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
      <div className="network-chip-bar" role="group" aria-label="Connection types">
        {GRAPH_BADGE_KINDS.map((kind) => {
          const active = kinds.has(kind);
          const loading = active && loadingKinds.has(kind);
          const meta = KIND_META[kind];
          return (
            <button
              key={kind}
              type="button"
              className="network-filter-chip"
              aria-pressed={active}
              onClick={() => toggleKind(kind)}
            >
              {loading ? (
                <Loader2 size={12} className="network-spin" aria-hidden />
              ) : (
                <span
                  className={`network-swatch ${meta.toneClass}${meta.dashed ? " network-swatch-dashed" : ""}`}
                  aria-hidden
                />
              )}
              <span>{meta.label}</span>
              {active && !loading && (
                <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
              )}
            </button>
          );
        })}
        <button
          type="button"
          className="network-filter-chip"
          aria-pressed={mutualOnly}
          onClick={() => setMutualOnly((prev) => !prev)}
        >
          <span className="network-swatch network-swatch-pine" aria-hidden />
          <span>Mutual only</span>
          {mutualOnly && (
            <Check size={13} strokeWidth={2.5} className="network-chip-check" aria-hidden />
          )}
        </button>
      </div>

      {(() => {
        const activeLoading = [...loadingKinds].filter((k) => kinds.has(k));
        if (activeLoading.length === 0) return null;
        return (
          <div className="network-inline-loading" role="status" aria-live="polite">
            <div
              className="network-loading-bar-track network-loading-bar-inline"
              aria-hidden="true"
            >
              <div className="network-loading-bar-sweep" />
            </div>
            <Text size="body-sm" tone="muted">
              Loading {activeLoading.map((k) => KIND_META[k].label.toLowerCase()).join(" and ")}…
            </Text>
          </div>
        );
      })()}

      {/* Main split: interactive canvas + right inspector / leaderboards */}
      <div ref={splitRef} className="network-split" data-fullscreen={fullscreen || undefined}>
        <Card variant="panel" className="network-canvas-card">
          {filtered.nodes.length === 0 ? (
            <div className="network-empty-stage">
              <Empty
                icon={Network}
                title="No connections match these filters"
                description={
                  scope === "trusted"
                    ? "Try switching to Everyone or enabling additional badge types."
                    : "Try turning off Mutual only or enabling additional badge types."
                }
              />
            </div>
          ) : (
            <GraphCanvas
              graph={filtered}
              layout={layout}
              selectedDid={selectedDid}
              selectedEdgeUri={activeEdge?.uri ?? null}
              focusNonce={focusNonce}
              fullscreen={fullscreen}
              onToggleFullscreen={toggleFullscreen}
              onSelectNode={setSelectedDid}
              onSelectEdge={setSelectedEdge}
            />
          )}
        </Card>

        <aside className="network-side-panel" aria-label="Graph details">
          {selectedDetails ? (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div className="network-inspector-identity">
                  <Avatar {...nodeAvatarProps(selectedDetails.node)} size="md" />
                  <div className="network-inspector-title-wrap">
                    <Heading level={2} size="heading" className="network-inspector-name">
                      {selectedDetails.node.displayName}
                    </Heading>
                    {selectedDetails.node.handle && (
                      <Text size="body-sm" tone="muted">
                        @{selectedDetails.node.handle}
                      </Text>
                    )}
                    {selectedDetails.metric?.trusted && (
                      <span className="network-trusted-pill">
                        <ShieldCheck size={13} aria-hidden />
                        Trusted evaluator
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="network-close-btn"
                  aria-label="Close inspector"
                  onClick={() => setSelectedDid(null)}
                >
                  <X size={15} aria-hidden />
                </button>
              </div>

              <dl className="network-inspector-metrics">
                <div>
                  <dt>Given</dt>
                  <dd>{selectedDetails.metric?.outDegree ?? 0}</dd>
                </div>
                <div>
                  <dt>Received</dt>
                  <dd>{selectedDetails.metric?.inDegree ?? 0}</dd>
                </div>
                <div>
                  <dt>Mutual</dt>
                  <dd>{selectedDetails.metric?.mutualCount ?? 0}</dd>
                </div>
              </dl>

              <div className="network-inspector-actions">
                <IntentLink
                  href={actorHref(selectedDetails.node)}
                  className="network-action-link network-action-secondary"
                >
                  View profile
                  <ArrowUpRight size={14} aria-hidden />
                </IntentLink>
              </div>

              {selectedDetails.outgoing.length > 0 && (
                <div className="network-neighbor-group">
                  <Eyebrow as="p">Recognized ({selectedDetails.outgoing.length})</Eyebrow>
                  <ul className="network-neighbor-list">
                    {selectedDetails.outgoing.map((edge) => {
                      const peer = nodeByDid.get(edge.subjectDid);
                      if (!peer) return null;
                      return (
                        <li key={edge.uri}>
                          <button
                            type="button"
                            className="network-neighbor-row"
                            onClick={() => focusNode(peer.did)}
                          >
                            <Avatar {...nodeAvatarProps(peer)} size="sm" />
                            <span className="network-neighbor-copy">
                              <span className="network-neighbor-name">{peer.displayName}</span>
                              <span className="network-neighbor-meta">
                                {edge.badgeTitle ?? KIND_META[edge.kind].label}
                                {selectedDetails.mutualDids.has(peer.did) ? " · Mutual" : ""}
                              </span>
                            </span>
                            <ArrowRight size={13} aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {selectedDetails.incoming.length > 0 && (
                <div className="network-neighbor-group">
                  <Eyebrow as="p">Recognized by ({selectedDetails.incoming.length})</Eyebrow>
                  <ul className="network-neighbor-list">
                    {selectedDetails.incoming.map((edge) => {
                      const peer = nodeByDid.get(edge.issuerDid);
                      if (!peer) return null;
                      return (
                        <li key={edge.uri}>
                          <button
                            type="button"
                            className="network-neighbor-row"
                            onClick={() => focusNode(peer.did)}
                          >
                            <Avatar {...nodeAvatarProps(peer)} size="sm" />
                            <span className="network-neighbor-copy">
                              <span className="network-neighbor-name">{peer.displayName}</span>
                              <span className="network-neighbor-meta">
                                {edge.badgeTitle ?? KIND_META[edge.kind].label}
                                {edge.date ? ` · ${edge.date}` : ""}
                              </span>
                            </span>
                            <ArrowRight size={13} aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </Card>
          ) : activeEdge ? (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div>
                  <Eyebrow as="p">{KIND_META[activeEdge.kind].label}</Eyebrow>
                  <Heading level={2} size="heading">
                    {activeEdge.badgeTitle ?? "Endorsement"}
                  </Heading>
                </div>
                <button
                  type="button"
                  className="network-close-btn"
                  aria-label="Close connection details"
                  onClick={() => setSelectedEdge(null)}
                >
                  <X size={15} aria-hidden />
                </button>
              </div>
              <div className="network-edge-parties">
                {(() => {
                  const issuer = nodeByDid.get(activeEdge.issuerDid);
                  const subject = nodeByDid.get(activeEdge.subjectDid);
                  return (
                    <>
                      {issuer && (
                        <button
                          type="button"
                          className="network-neighbor-row"
                          onClick={() => focusNode(issuer.did)}
                        >
                          <Avatar {...nodeAvatarProps(issuer)} size="sm" />
                          <span className="network-neighbor-copy">
                            <span className="network-neighbor-meta">From</span>
                            <span className="network-neighbor-name">{issuer.displayName}</span>
                          </span>
                        </button>
                      )}
                      {subject && (
                        <button
                          type="button"
                          className="network-neighbor-row"
                          onClick={() => focusNode(subject.did)}
                        >
                          <Avatar {...nodeAvatarProps(subject)} size="sm" />
                          <span className="network-neighbor-copy">
                            <span className="network-neighbor-meta">To</span>
                            <span className="network-neighbor-name">{subject.displayName}</span>
                          </span>
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
              {activeEdge.note && (
                <Text size="body-sm" className="network-edge-note">
                  &ldquo;{activeEdge.note}&rdquo;
                </Text>
              )}
              {activeEdge.date && (
                <Text size="body-sm" tone="muted">
                  Awarded {activeEdge.date}
                </Text>
              )}
              {(() => {
                const href = activeEdge.badgeUri ? badgeHrefFromUri(activeEdge.badgeUri) : null;
                if (!href) return null;
                return (
                  <div className="network-inspector-actions">
                    <IntentLink
                      href={href}
                      className="network-action-link network-action-secondary"
                    >
                      Open badge
                      <ArrowUpRight size={14} aria-hidden />
                    </IntentLink>
                  </div>
                );
              })()}
            </Card>
          ) : (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-leaderboard-section">
                <Eyebrow as="p">Most recognized</Eyebrow>
                {filtered.mostRecognized.length === 0 ? (
                  <Text size="body-sm" tone="muted">
                    No accounts in current view.
                  </Text>
                ) : (
                  <ol className="network-leaderboard-list">
                    {filtered.mostRecognized.map(({ node, count }) => (
                      <li key={node.did}>
                        <button
                          type="button"
                          className="network-leaderboard-row"
                          onClick={() => focusNode(node.did)}
                        >
                          <Avatar {...nodeAvatarProps(node)} size="sm" />
                          <span className="network-leaderboard-name">{node.displayName}</span>
                          <span className="network-leaderboard-count">{count}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="network-leaderboard-section">
                <Eyebrow as="p">Top endorsers</Eyebrow>
                {filtered.topIssuers.length === 0 ? (
                  <Text size="body-sm" tone="muted">
                    No endorsers in current view.
                  </Text>
                ) : (
                  <ol className="network-leaderboard-list">
                    {filtered.topIssuers.map(({ node, count }) => (
                      <li key={node.did}>
                        <button
                          type="button"
                          className="network-leaderboard-row"
                          onClick={() => focusNode(node.did)}
                        >
                          <Avatar {...nodeAvatarProps(node)} size="sm" />
                          <span className="network-leaderboard-name">{node.displayName}</span>
                          <span className="network-leaderboard-count">{count}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <Text size="body-sm" tone="muted" className="network-side-hint">
                Click any account or line to inspect endorsements and notes. Drag nodes or scroll to
                zoom.
              </Text>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
