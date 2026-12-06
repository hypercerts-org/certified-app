"use client";

// Interactive Network Graph (/graph) explorer: account search, customizable
// trusted-evaluator scope & connection-type filters, focused ego-graph mode,
// clickable leaderboards, and account/connection detail inspectors synced to URL.

import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  Checkbox,
  Eyebrow,
  Heading,
  Input,
  Popover,
  PopoverContent,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Focus,
  Loader2,
  Minimize2,
  Network,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { avatarOf } from "@/components/actor";
import { Empty } from "@/components/empty";
import { GraphCanvas } from "@/components/network/graph-canvas";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import { formatCount } from "@/lib/format";
import {
  extractNeighborhood,
  filterNetworkGraph,
  GRAPH_BADGE_KINDS,
  type GraphBadgeKind,
  type GraphEdge,
  type GraphFocusDepth,
  type GraphFocusDirection,
  type GraphNode,
  type GraphScopeMode,
  type NetworkGraphData,
  pairKey,
} from "@/lib/network/graph-model";
import { networkGraphKindQuery } from "@/lib/query-keys";
import { actorHref, badgeHref } from "@/lib/routes";

const DEFAULT_KINDS: readonly GraphBadgeKind[] = ["endorsement", "award"];

const KIND_META: Record<
  GraphBadgeKind,
  { label: string; singular: string; toneClass: string; dashed?: boolean }
> = {
  endorsement: {
    label: "Endorsements",
    singular: "Endorsement",
    toneClass: "network-swatch-indigo",
  },
  award: { label: "Awards", singular: "Award", toneClass: "network-swatch-ochre" },
  recognition: { label: "Recognitions", singular: "Recognition", toneClass: "network-swatch-pine" },
  participation: {
    label: "Participation",
    singular: "Participation",
    toneClass: "network-swatch-terracotta",
    dashed: true,
  },
};

const DEGREE_OPTIONS: readonly { value: GraphFocusDepth; label: string }[] = [
  { value: 1, label: "1st degree" },
  { value: 2, label: "2nd degree" },
  { value: 3, label: "3rd degree" },
];

const DIRECTION_OPTIONS: readonly {
  value: GraphFocusDirection;
  label: string;
  title: string;
}[] = [
  { value: "both", label: "Both", title: "Show both given and received connections" },
  {
    value: "outgoing",
    label: "Given",
    title: "Connections issued by this account and their onward chain",
  },
  {
    value: "incoming",
    label: "Received",
    title: "Connections received by this account and who issued them",
  },
];

function hopLabel(hop: number): string {
  if (hop === 0) return "Focused account";
  if (hop === 1) return "1st-degree connection";
  if (hop === 2) return "2nd-degree connection";
  return "3rd-degree connection";
}

function badgeHrefFromUri(uri: string): string | null {
  const parts = uri.slice("at://".length).split("/");
  if (parts.length !== 3 || !parts[0] || !parts[2]) return null;
  return badgeHref({ ownerDid: parts[0], rkey: parts[2] });
}

function shortDid(did: string): string {
  return did.length > 22 ? `${did.slice(0, 12)}…${did.slice(-6)}` : did;
}

const GRAPH_LOADING_STAGES = [
  "Reading public endorsements, awards, and recognitions…",
  "Resolving account profiles and handles…",
  "Computing trust neighborhoods and network layout…",
] as const;

/** Co-located Suspense fallback matching `/graph`'s 2-row toolbar, canvas stage, and side panel. */
export function GraphExplorerSkeleton() {
  return (
    <NetworkLoadingStage
      eyebrow="Endorsement network"
      title="Mapping who vouches for whom"
      stages={GRAPH_LOADING_STAGES}
      statSlots={0}
      splitClassName="network-graph-split"
      controls={
        <div className="network-controls-stack" aria-hidden>
          <div className="network-toolbar">
            <Skeleton variant="box" className="network-skeleton-search" />
            <Skeleton variant="box" className="network-skeleton-scope" />
          </div>
          <div className="feed-kind-bar network-kind-bar">
            {GRAPH_BADGE_KINDS.map((kind) => (
              <Skeleton key={kind} variant="box" className="network-skeleton-chip" />
            ))}
          </div>
        </div>
      }
    />
  );
}

export function GraphExplorer({ data: initialData }: { data: NetworkGraphData }) {
  const [warmupReady, setWarmupReady] = useState(false);

  const hasTrusted = initialData.trustedDids.length > 0;

  const [scope, setScope] = useState<GraphScopeMode>(hasTrusted ? "trusted" : "everyone");
  const [selectedTrustedDids, setSelectedTrustedDids] = useState<Set<string>>(
    () => new Set(initialData.trustedDids),
  );
  const [trustedMenuOpen, setTrustedMenuOpen] = useState(false);
  const [kinds, setKinds] = useState<Set<GraphBadgeKind>>(() => new Set(DEFAULT_KINDS));
  const [focusRootDid, setFocusRootDid] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState<GraphFocusDepth>(1);
  const [focusDirection, setFocusDirection] = useState<GraphFocusDirection>("both");
  const [selectedDid, setSelectedDid] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActiveIdx, setSearchActiveIdx] = useState(-1);
  const [leaderboardTab, setLeaderboardTab] = useState<"received" | "given">("received");
  const [hydratedUrl, setHydratedUrl] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const explorerRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const trustedTriggerRef = useRef<HTMLButtonElement>(null);

  // Quietly warm up participation in the background right after initial paint
  // so toggling it on later is instant.
  useEffect(() => {
    const timer = window.setTimeout(() => setWarmupReady(true), 250);
    return () => window.clearTimeout(timer);
  }, []);

  const participationNeeded =
    !initialData.loadedKinds.includes("participation") &&
    (kinds.has("participation") || warmupReady);
  const participationQuery = useQuery(networkGraphKindQuery("participation", participationNeeded));

  const data = useMemo<NetworkGraphData>(() => {
    const slice = participationQuery.data;
    if (!slice || initialData.loadedKinds.includes(slice.kind)) return initialData;
    const nodeMap = new Map(initialData.nodes.map((n) => [n.did, n]));
    for (const n of slice.nodes) {
      const existing = nodeMap.get(n.did);
      if (!existing) {
        nodeMap.set(n.did, n);
      } else if (!existing.handle && n.handle) {
        nodeMap.set(n.did, { ...existing, handle: n.handle });
      }
    }
    const seenUris = new Set(initialData.edges.map((e) => e.uri));
    const mergedEdges = [...initialData.edges];
    for (const e of slice.edges) {
      if (!seenUris.has(e.uri)) mergedEdges.push(e);
    }
    return {
      ...initialData,
      nodes: [...nodeMap.values()],
      edges: mergedEdges,
      loadedKinds: [...initialData.loadedKinds, slice.kind],
      truncatedKinds: slice.truncated
        ? [...new Set([...initialData.truncatedKinds, slice.kind])]
        : initialData.truncatedKinds,
    };
  }, [initialData, participationQuery.data]);

  const isLoadingParticipation =
    kinds.has("participation") &&
    !data.loadedKinds.includes("participation") &&
    participationQuery.isFetching;

  const showParticipationError =
    kinds.has("participation") &&
    !data.loadedKinds.includes("participation") &&
    participationQuery.isError;

  useEffect(() => {
    const onFsChange = () => {
      const target = explorerRef.current;
      setFullscreen(Boolean(target && document.fullscreenElement === target));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !trustedMenuOpen && !document.fullscreenElement) {
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [fullscreen, trustedMenuOpen]);

  const handleTrustedMenuChange = useCallback((open: boolean) => {
    setTrustedMenuOpen(open);
    if (!open) {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          trustedTriggerRef.current?.focus();
        }
      });
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const target = explorerRef.current;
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

  // Hydrate deep-linked URL state once on mount (?focus=, ?depth=, ?dir=, ?select=, ?scope=, ?trusted=, ?kinds=).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawScope = params.get("scope");
    if (rawScope === "everyone" || (rawScope === "trusted" && hasTrusted)) {
      setScope(rawScope);
    }
    const rawTrusted = params.get("trusted");
    if (rawTrusted && hasTrusted) {
      const validSet = new Set(initialData.trustedDids);
      const parsed = rawTrusted.split(",").filter((did) => validSet.has(did));
      if (parsed.length > 0) setSelectedTrustedDids(new Set(parsed));
    }
    const rawKinds = params.get("kinds");
    if (rawKinds) {
      const parsed = rawKinds
        .split(",")
        .filter((k): k is GraphBadgeKind => (GRAPH_BADGE_KINDS as readonly string[]).includes(k));
      if (parsed.length > 0) setKinds(new Set(parsed));
    }
    const rawDepth = params.get("depth");
    if (rawDepth === "1" || rawDepth === "2" || rawDepth === "3") {
      setFocusDepth(Number(rawDepth) as GraphFocusDepth);
    }
    const rawDir = params.get("dir");
    if (rawDir === "both" || rawDir === "outgoing" || rawDir === "incoming") {
      setFocusDirection(rawDir);
    }
    const focus = params.get("focus");
    const select = params.get("select");
    if (focus) {
      setFocusRootDid(focus);
      setSelectedDid(focus);
    } else if (select) {
      setSelectedDid(select);
      setFocusNonce((n) => n + 1);
    }
    setHydratedUrl(true);
  }, [hasTrusted, initialData.trustedDids]);

  const activeTrustedDids = scope === "trusted" ? selectedTrustedDids : undefined;

  const baseFiltered = useMemo(
    () => filterNetworkGraph(data, { scope, kinds, activeTrustedDids }),
    [data, scope, kinds, activeTrustedDids],
  );

  // Scoped per-kind edge counts so each chip previews how many connections exist before toggling.
  const kindCounts = useMemo(() => {
    const allForScope = filterNetworkGraph(data, {
      scope,
      kinds: new Set(GRAPH_BADGE_KINDS),
      activeTrustedDids,
    });
    const counts: Record<GraphBadgeKind, number> = {
      endorsement: 0,
      award: 0,
      recognition: 0,
      participation: 0,
    };
    for (const edge of allForScope.edges) {
      counts[edge.kind] += 1;
    }
    return counts;
  }, [data, scope, activeTrustedDids]);

  // Full-network fallback map so searching still finds accounts outside Trusted scope
  // and auto-switches to Everyone when picked.
  const allScopedFiltered = useMemo(
    () =>
      scope === "trusted" ? filterNetworkGraph(data, { scope: "everyone", kinds }) : baseFiltered,
    [data, scope, kinds, baseFiltered],
  );

  const allNodesByDid = useMemo(() => new Map(data.nodes.map((n) => [n.did, n])), [data.nodes]);

  const trustedEvaluators = useMemo(() => {
    const issuedByDid = new Map<string, number>();
    for (const edge of data.edges) {
      if (edge.issuerDid === edge.subjectDid || !kinds.has(edge.kind)) continue;
      issuedByDid.set(edge.issuerDid, (issuedByDid.get(edge.issuerDid) ?? 0) + 1);
    }
    return data.trustedDids
      .map((did) => {
        const node = allNodesByDid.get(did) ?? {
          did,
          handle: null,
          displayName: shortDid(did),
          avatarUrl: null,
          isOrganization: false,
        };
        return {
          did,
          node,
          issuedCount: issuedByDid.get(did) ?? 0,
        };
      })
      .sort(
        (a, b) =>
          b.issuedCount - a.issuedCount || a.node.displayName.localeCompare(b.node.displayName),
      );
  }, [data.trustedDids, data.edges, kinds, allNodesByDid]);

  const toggleTrustedEvaluator = useCallback((did: string) => {
    setScope("trusted");
    setSelectedTrustedDids((prev) => {
      const next = new Set(prev);
      if (next.has(did)) next.delete(did);
      else next.add(did);
      return next;
    });
  }, []);

  const selectAllTrustedEvaluators = useCallback(() => {
    setScope("trusted");
    setSelectedTrustedDids(new Set(data.trustedDids));
  }, [data.trustedDids]);

  const clearTrustedEvaluators = useCallback(() => {
    setScope("trusted");
    setSelectedTrustedDids(new Set());
  }, []);

  const neighborhood = useMemo(() => {
    if (!focusRootDid) return null;
    return extractNeighborhood(
      baseFiltered,
      focusRootDid,
      focusDepth,
      focusDirection,
      data.trustedDids,
      allNodesByDid.get(focusRootDid),
    );
  }, [baseFiltered, focusRootDid, focusDepth, focusDirection, data.trustedDids, allNodesByDid]);

  const filtered = neighborhood ? neighborhood.graph : baseFiltered;

  const nodeByDid = useMemo(
    () => new Map(filtered.nodes.map((node) => [node.did, node])),
    [filtered.nodes],
  );

  const focusAccount = useCallback(
    (did: string, options?: { expandScope?: boolean; depth?: GraphFocusDepth }) => {
      if (options?.expandScope) setScope("everyone");
      setFocusRootDid(did);
      setFocusDepth(options?.depth ?? 1);
      setSelectedEdge(null);
      setSelectedDid(did);
      setSearch("");
      setSearchOpen(false);
    },
    [],
  );

  const clearFocus = useCallback(() => {
    setFocusRootDid(null);
    setFocusDepth(1);
    setFocusDirection("both");
    setSelectedEdge(null);
  }, []);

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
    const matchesNode = (node: GraphNode) =>
      node.displayName.toLowerCase().includes(q) ||
      (node.handle?.toLowerCase().includes(q) ?? false) ||
      node.did.toLowerCase().includes(q);

    const inScope: { node: GraphNode; connections: number; outsideTrusted: boolean }[] = [];
    const seen = new Set<string>();
    for (const node of baseFiltered.nodes) {
      if (!matchesNode(node)) continue;
      seen.add(node.did);
      inScope.push({
        node,
        connections: baseFiltered.metrics.get(node.did)?.totalDegree ?? 0,
        outsideTrusted: false,
      });
      if (inScope.length >= 8) return inScope;
    }

    if (scope === "trusted") {
      for (const node of allScopedFiltered.nodes) {
        if (seen.has(node.did) || !matchesNode(node)) continue;
        inScope.push({
          node,
          connections: allScopedFiltered.metrics.get(node.did)?.totalDegree ?? 0,
          outsideTrusted: true,
        });
        if (inScope.length >= 8) break;
      }
    }
    return inScope;
  }, [baseFiltered, allScopedFiltered, scope, search]);

  const focusRootNode = focusRootDid
    ? (nodeByDid.get(focusRootDid) ?? allNodesByDid.get(focusRootDid) ?? null)
    : null;

  // Selected node's grouped connections for the detail inspector.
  const selectedDetails = useMemo(() => {
    if (!selectedDid) return null;
    const node = nodeByDid.get(selectedDid);
    if (!node) return null;
    const metric = filtered.metrics.get(selectedDid);
    const fullMetric =
      neighborhood && selectedDid !== focusRootDid
        ? baseFiltered.metrics.get(selectedDid)
        : undefined;
    const outgoing = filtered.edges.filter((e) => e.issuerDid === selectedDid);
    const incoming = filtered.edges.filter((e) => e.subjectDid === selectedDid);
    const mutualDids = new Set<string>();
    for (const e of outgoing) {
      if (filtered.mutualPairs.has(pairKey(e.issuerDid, e.subjectDid))) {
        mutualDids.add(e.subjectDid);
      }
    }
    return { node, metric, fullMetric, outgoing, incoming, mutualDids };
  }, [selectedDid, nodeByDid, filtered, neighborhood, focusRootDid, baseFiltered]);

  const activeSelectedDid = selectedDetails?.node.did ?? null;
  const activeEdge =
    selectedEdge && filtered.edges.some((e) => e.uri === selectedEdge.uri) ? selectedEdge : null;

  // Sync URL cleanly without triggering Next.js server re-fetches.
  useEffect(() => {
    if (!hydratedUrl) return;
    const params = new URLSearchParams();
    const defaultScope: GraphScopeMode = hasTrusted ? "trusted" : "everyone";
    if (scope !== defaultScope) params.set("scope", scope);
    if (
      scope === "trusted" &&
      selectedTrustedDids.size > 0 &&
      selectedTrustedDids.size < data.trustedDids.length
    ) {
      params.set("trusted", [...selectedTrustedDids].sort().join(","));
    }
    const sortedKinds = [...kinds].sort().join(",");
    const defaultKindsStr = [...DEFAULT_KINDS].sort().join(",");
    if (sortedKinds !== defaultKindsStr) params.set("kinds", sortedKinds);
    if (focusRootDid) {
      params.set("focus", focusRootDid);
      if (focusDepth !== 1) params.set("depth", String(focusDepth));
      if (focusDirection !== "both") params.set("dir", focusDirection);
    } else if (activeSelectedDid) {
      params.set("select", activeSelectedDid);
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [
    hydratedUrl,
    scope,
    selectedTrustedDids,
    data.trustedDids.length,
    kinds,
    focusRootDid,
    focusDepth,
    focusDirection,
    activeSelectedDid,
    hasTrusted,
  ]);

  const activeTruncatedKinds = data.truncatedKinds.filter((kind) => kinds.has(kind));
  const showEveryoneWarning = hasTrusted && scope === "everyone";
  const showSearchList = searchOpen && search.trim().length > 0;

  return (
    <div
      ref={explorerRef}
      className="network-explorer"
      data-fullscreen={fullscreen || undefined}
      data-has-banner={
        showEveryoneWarning || activeTruncatedKinds.length > 0 || showParticipationError
          ? "true"
          : undefined
      }
      data-focused={neighborhood ? "true" : undefined}
    >
      {activeTruncatedKinds.length > 0 && (
        <Banner tone="info">
          Showing the most recent{" "}
          {activeTruncatedKinds.map((k) => KIND_META[k].label.toLowerCase()).join(", ")}
          {kinds.has("endorsement") ? " (all endorsements are included)." : "."}
        </Banner>
      )}

      {/* Compact 2-row control header: (1) search + scope, (2) connection chips */}
      <div className="network-controls-stack">
        <div className="network-toolbar">
          <div ref={searchWrapRef} className="network-search-wrap">
            <Search size={15} className="network-search-icon" aria-hidden />
            <Input
              type="search"
              role="combobox"
              aria-expanded={showSearchList}
              aria-controls={showSearchList ? "graph-search-listbox" : undefined}
              aria-activedescendant={
                showSearchList && searchActiveIdx >= 0 && searchMatches[searchActiveIdx]
                  ? `graph-search-option-${searchActiveIdx}`
                  : undefined
              }
              aria-autocomplete="list"
              value={search}
              placeholder="Search accounts…"
              aria-label="Search accounts to explore connections"
              className="network-search-input"
              onFocus={() => setSearchOpen(true)}
              onBlur={(e) => {
                if (searchWrapRef.current?.contains(e.relatedTarget as Node | null)) return;
                setSearchOpen(false);
                setSearchActiveIdx(-1);
              }}
              onKeyDown={(e) => {
                if (!showSearchList) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSearchActiveIdx((prev) =>
                    searchMatches.length === 0 ? -1 : (prev + 1) % searchMatches.length,
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSearchActiveIdx((prev) =>
                    searchMatches.length === 0
                      ? -1
                      : (prev - 1 + searchMatches.length) % searchMatches.length,
                  );
                } else if (e.key === "Enter" && searchMatches.length > 0) {
                  e.preventDefault();
                  const picked = searchMatches[Math.max(searchActiveIdx, 0)];
                  if (picked) {
                    focusAccount(picked.node.did, { expandScope: picked.outsideTrusted });
                    setSearchActiveIdx(-1);
                  }
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setSearchOpen(false);
                  setSearchActiveIdx(-1);
                }
              }}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOpen(true);
                setSearchActiveIdx(-1);
              }}
            />
            {showSearchList && (
              <div
                id="graph-search-listbox"
                role="listbox"
                className="network-search-results"
                aria-label="Matching accounts"
              >
                {searchMatches.length === 0 ? (
                  <p className="network-search-empty">No matching accounts</p>
                ) : (
                  searchMatches.map(({ node, connections, outsideTrusted }, idx) => (
                    <button
                      key={node.did}
                      id={`graph-search-option-${idx}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={idx === searchActiveIdx}
                      className="network-search-option"
                      data-active={idx === searchActiveIdx || undefined}
                      onMouseEnter={() => setSearchActiveIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        focusAccount(node.did, { expandScope: outsideTrusted });
                        setSearchActiveIdx(-1);
                      }}
                      onClick={() => {
                        focusAccount(node.did, { expandScope: outsideTrusted });
                        setSearchActiveIdx(-1);
                      }}
                    >
                      <Avatar {...avatarOf(node)} size="sm" />
                      <span className="network-search-option-copy">
                        <span className="network-search-option-name">{node.displayName}</span>
                        <span className="network-search-option-handle">
                          {node.handle ? `@${node.handle}` : node.did}
                          {outsideTrusted ? " · Outside trusted" : ""}
                        </span>
                      </span>
                      <span className="network-search-option-count">{connections}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="network-toolbar-controls">
            {hasTrusted && (
              <Popover
                kind="dialog"
                open={trustedMenuOpen}
                onOpenChange={handleTrustedMenuChange}
                className="network-trusted-wrap"
              >
                {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
                <div className="work-filter-switch" role="group" aria-label="Network scope">
                  <button
                    ref={trustedTriggerRef}
                    type="button"
                    className="work-filter-option network-trusted-trigger"
                    aria-pressed={scope === "trusted"}
                    aria-expanded={scope === "trusted" ? trustedMenuOpen : undefined}
                    aria-haspopup={scope === "trusted" ? "dialog" : undefined}
                    onClick={() => {
                      if (scope !== "trusted") {
                        setScope("trusted");
                      } else {
                        setTrustedMenuOpen((open) => !open);
                      }
                    }}
                  >
                    <span>Trusted evaluators</span>
                    <span className="network-trusted-count">
                      {selectedTrustedDids.size === data.trustedDids.length
                        ? data.trustedDids.length
                        : `${selectedTrustedDids.size}/${data.trustedDids.length}`}
                    </span>
                    <ChevronDown
                      size={14}
                      aria-hidden
                      className="network-trusted-chevron"
                      data-open={trustedMenuOpen || undefined}
                    />
                  </button>
                  <button
                    type="button"
                    className="work-filter-option"
                    aria-pressed={scope === "everyone"}
                    onClick={() => {
                      setScope("everyone");
                      setTrustedMenuOpen(false);
                    }}
                  >
                    Everyone
                  </button>
                </div>

                <PopoverContent
                  align="end"
                  label="Filter trusted evaluators"
                  className="network-trusted-panel"
                >
                  <div className="network-trusted-panel-body">
                    <div className="network-trusted-panel-head">
                      <Text
                        as="p"
                        size="body-sm"
                        tone="ink"
                        className="network-trusted-panel-title"
                      >
                        Trusted evaluators ({selectedTrustedDids.size}/{data.trustedDids.length})
                      </Text>
                      <div className="network-trusted-panel-actions">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={selectedTrustedDids.size === data.trustedDids.length}
                          onClick={selectAllTrustedEvaluators}
                        >
                          All
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={selectedTrustedDids.size === 0}
                          onClick={clearTrustedEvaluators}
                        >
                          None
                        </Button>
                      </div>
                    </div>

                    <ul className="network-trusted-list divided">
                      {trustedEvaluators.map(({ did, node, issuedCount }) => {
                        const checked = selectedTrustedDids.has(did);
                        const label = node.displayName.startsWith("did:")
                          ? shortDid(did)
                          : node.displayName;
                        return (
                          <li key={did} className="network-trusted-item">
                            <Checkbox
                              align="center"
                              checked={checked}
                              onChange={() => toggleTrustedEvaluator(did)}
                              label={
                                <span className="network-trusted-label">
                                  <Avatar {...avatarOf(node)} size="sm" />
                                  <span className="network-trusted-row-copy">
                                    <span className="network-trusted-row-name">{label}</span>
                                    <span className="network-trusted-row-meta">
                                      {node.handle ? `@${node.handle}` : shortDid(did)}
                                      {` · ${issuedCount}`}
                                    </span>
                                  </span>
                                </span>
                              }
                            />
                          </li>
                        );
                      })}
                    </ul>

                    <Text as="p" size="body-sm" tone="muted" className="network-trusted-panel-foot">
                      Includes accounts reachable through the selected evaluators&apos; connections.
                    </Text>
                  </div>
                </PopoverContent>
              </Popover>
            )}
            {fullscreen && (
              <Button type="button" variant="secondary" size="sm" onClick={toggleFullscreen}>
                <Minimize2 size={14} aria-hidden />
                Exit full screen
              </Button>
            )}
          </div>
        </div>

        {/* Edge-kind filter chips (shares Tier-2 .feed-kind-bar pattern with /feed) */}
        {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */}
        <div className="feed-kind-bar network-kind-bar" role="group" aria-label="Connection types">
          {GRAPH_BADGE_KINDS.map((kind) => {
            const active = kinds.has(kind);
            const isLastActive = active && kinds.size <= 1;
            const loading = kind === "participation" && isLoadingParticipation;
            const loaded = data.loadedKinds.includes(kind);
            const meta = KIND_META[kind];
            return (
              <button
                key={kind}
                type="button"
                className="feed-kind-chip network-kind-chip"
                aria-pressed={active}
                aria-disabled={isLastActive || undefined}
                title={
                  isLastActive
                    ? "At least one connection type must remain active"
                    : `${active ? "Hide" : "Show"} ${meta.label.toLowerCase()}`
                }
                onClick={() => toggleKind(kind)}
              >
                {loading ? (
                  <Loader2 size={12} className="network-spin" aria-hidden />
                ) : (
                  <span
                    className={`network-swatch network-swatch-line ${meta.toneClass}${meta.dashed ? " network-swatch-dashed" : ""}`}
                    aria-hidden
                  />
                )}
                <span>
                  {meta.label}
                  {loaded ? ` (${formatCount(kindCounts[kind])})` : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {showEveryoneWarning && (
        <Banner tone="warning" className="network-slim-banner">
          <span className="network-banner-inline">
            <span>Showing all public records, including unverified accounts and test data.</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => setScope("trusted")}>
              Trusted only
            </Button>
          </span>
        </Banner>
      )}

      {showParticipationError && (
        <Banner tone="warning" className="network-slim-banner">
          <span className="network-banner-inline">
            <span>Couldn&apos;t load participation records right now.</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void participationQuery.refetch()}
            >
              Retry
            </Button>
          </span>
        </Banner>
      )}

      {isLoadingParticipation && (
        <div className="network-inline-loading" role="status" aria-live="polite">
          <div className="network-loading-bar-track network-loading-bar-inline" aria-hidden="true">
            <div className="network-loading-bar-sweep" />
          </div>
          <Text size="body-sm" tone="muted">
            Loading participation…
          </Text>
        </div>
      )}

      {neighborhood && focusRootNode && (
        <section className="network-focus-bar" aria-label="Focused account connections">
          <button
            type="button"
            className="network-focus-identity"
            onClick={() => {
              setSelectedEdge(null);
              setSelectedDid(focusRootNode.did);
            }}
          >
            <Avatar {...avatarOf(focusRootNode)} size="sm" />
            <span className="network-focus-identity-copy">
              <span className="network-focus-eyebrow">Focused account</span>
              <span className="network-focus-name">
                {focusRootNode.displayName}
                {focusRootNode.handle && (
                  <span className="network-focus-handle"> @{focusRootNode.handle}</span>
                )}
              </span>
            </span>
          </button>

          <div className="network-focus-controls">
            {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
            <div className="work-filter-switch" role="group" aria-label="Connection direction">
              {DIRECTION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="work-filter-option"
                  aria-pressed={focusDirection === opt.value}
                  title={opt.title}
                  onClick={() => setFocusDirection(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
            <div
              className="work-filter-switch network-focus-degrees"
              role="group"
              aria-label="Degrees of connection"
            >
              {DEGREE_OPTIONS.map((opt) => {
                const count = neighborhood.countsByDegree[opt.value];
                const disabled = opt.value > 1 && count === 0;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className="work-filter-option network-degree-option"
                    aria-pressed={focusDepth === opt.value}
                    disabled={disabled}
                    onClick={() => setFocusDepth(opt.value)}
                  >
                    <span>{opt.label}</span>
                    <span className="network-degree-count">{formatCount(count)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <Button type="button" variant="secondary" size="sm" onClick={clearFocus}>
            <X size={14} aria-hidden />
            Exit focus
          </Button>
        </section>
      )}

      {/* Main split: interactive canvas + right inspector / leaderboards */}
      <div className="network-split network-graph-split">
        <Card variant="panel" className="network-canvas-card">
          {filtered.nodes.length === 0 ? (
            <div className="network-empty-stage">
              <Empty
                icon={Network}
                title={
                  scope === "trusted" && selectedTrustedDids.size === 0
                    ? "No trusted evaluators selected"
                    : "No connections match these filters"
                }
                description={
                  scope === "trusted" && selectedTrustedDids.size === 0
                    ? "Select one or more evaluators from the Trusted evaluators menu, or switch to Everyone."
                    : scope === "trusted"
                      ? "Try selecting additional evaluators, switching to Everyone, or enabling more connection types."
                      : "Try enabling additional connection types."
                }
                action={
                  scope === "trusted" && selectedTrustedDids.size < data.trustedDids.length ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={selectAllTrustedEvaluators}
                    >
                      Select all trusted evaluators
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <GraphCanvas
              graph={filtered}
              selectedDid={activeSelectedDid}
              selectedEdgeUri={activeEdge?.uri ?? null}
              focusRootDid={neighborhood ? neighborhood.rootDid : null}
              hopByDid={neighborhood ? neighborhood.hopByDid : null}
              focusNonce={focusNonce}
              fullscreen={fullscreen}
              onToggleFullscreen={toggleFullscreen}
              onSelectNode={setSelectedDid}
              onFocusNode={focusAccount}
              onSelectEdge={setSelectedEdge}
            />
          )}
        </Card>

        <aside className="network-side-panel" aria-label="Graph details">
          {selectedDetails ? (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div className="network-inspector-identity">
                  <Avatar {...avatarOf(selectedDetails.node)} size="md" />
                  <div className="network-inspector-title-wrap">
                    <Heading level={2} size="heading" className="network-inspector-name">
                      {selectedDetails.node.displayName}
                    </Heading>
                    {selectedDetails.node.handle && (
                      <Text size="body-sm" tone="muted">
                        @{selectedDetails.node.handle}
                      </Text>
                    )}
                    <div className="network-inspector-badges">
                      {neighborhood?.hopByDid.has(selectedDetails.node.did) && (
                        <Badge variant="neutral">
                          {hopLabel(neighborhood.hopByDid.get(selectedDetails.node.did) ?? 0)}
                        </Badge>
                      )}
                      {selectedDetails.metric?.trusted && (
                        <Badge variant="success" icon={<ShieldCheck size={12} aria-hidden />}>
                          Trusted evaluator
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  tooltip=""
                  className="network-icon-close"
                  aria-label="Close inspector"
                  onClick={() => setSelectedDid(null)}
                >
                  <X size={15} aria-hidden />
                </Button>
              </div>

              <dl className="network-inspector-metrics">
                <div>
                  <dt>Given</dt>
                  <dd>
                    {selectedDetails.metric?.outDegree ?? 0}
                    {selectedDetails.fullMetric &&
                      selectedDetails.fullMetric.outDegree >
                        (selectedDetails.metric?.outDegree ?? 0) && (
                        <span className="network-metric-total">
                          /{selectedDetails.fullMetric.outDegree}
                        </span>
                      )}
                  </dd>
                </div>
                <div>
                  <dt>Received</dt>
                  <dd>
                    {selectedDetails.metric?.inDegree ?? 0}
                    {selectedDetails.fullMetric &&
                      selectedDetails.fullMetric.inDegree >
                        (selectedDetails.metric?.inDegree ?? 0) && (
                        <span className="network-metric-total">
                          /{selectedDetails.fullMetric.inDegree}
                        </span>
                      )}
                  </dd>
                </div>
                <div>
                  <dt>Mutual</dt>
                  <dd>{selectedDetails.metric?.mutualCount ?? 0}</dd>
                </div>
              </dl>

              <div className="network-inspector-actions">
                {focusRootDid !== selectedDetails.node.did && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => focusAccount(selectedDetails.node.did)}
                  >
                    <Focus size={14} aria-hidden />
                    {focusRootDid ? "Center graph here" : "Focus connections"}
                  </Button>
                )}
                <Button variant="secondary" size="sm" href={actorHref(selectedDetails.node)}>
                  View profile
                  <ArrowUpRight size={14} aria-hidden />
                </Button>
              </div>

              <div className="network-inspector-scroll">
                {selectedDetails.outgoing.length > 0 && (
                  <div className="network-neighbor-group">
                    <h3 className="network-heading-eyebrow">
                      <Eyebrow as="span">Given ({selectedDetails.outgoing.length})</Eyebrow>
                    </h3>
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
                              <Avatar {...avatarOf(peer)} size="sm" />
                              <span className="network-neighbor-copy">
                                <span className="network-neighbor-name">{peer.displayName}</span>
                                <span className="network-neighbor-meta">
                                  {edge.badgeTitle ?? KIND_META[edge.kind].singular}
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
                    <h3 className="network-heading-eyebrow">
                      <Eyebrow as="span">Received ({selectedDetails.incoming.length})</Eyebrow>
                    </h3>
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
                              <Avatar {...avatarOf(peer)} size="sm" />
                              <span className="network-neighbor-copy">
                                <span className="network-neighbor-name">{peer.displayName}</span>
                                <span className="network-neighbor-meta">
                                  {edge.badgeTitle ?? KIND_META[edge.kind].singular}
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

                {selectedDetails.outgoing.length === 0 && selectedDetails.incoming.length === 0 && (
                  <Text size="body-sm" tone="muted">
                    No {focusDirection === "both" ? "" : `${focusDirection} `}connections in this
                    view.
                  </Text>
                )}
              </div>
            </Card>
          ) : activeEdge ? (
            <Card variant="panel" className="network-inspector-card">
              <div className="network-inspector-head">
                <div>
                  <Eyebrow as="p">{KIND_META[activeEdge.kind].label}</Eyebrow>
                  <Heading level={2} size="heading">
                    {activeEdge.badgeTitle ?? KIND_META[activeEdge.kind].singular}
                  </Heading>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  tooltip=""
                  className="network-icon-close"
                  aria-label="Close connection details"
                  onClick={() => setSelectedEdge(null)}
                >
                  <X size={15} aria-hidden />
                </Button>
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
                          <Avatar {...avatarOf(issuer)} size="sm" />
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
                          <Avatar {...avatarOf(subject)} size="sm" />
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
                  Issued {activeEdge.date}
                </Text>
              )}
              {(() => {
                const href = activeEdge.badgeUri ? badgeHrefFromUri(activeEdge.badgeUri) : null;
                if (!href) return null;
                return (
                  <div className="network-inspector-actions">
                    <Button variant="secondary" size="sm" href={href}>
                      Open badge
                      <ArrowUpRight size={14} aria-hidden />
                    </Button>
                  </div>
                );
              })()}
            </Card>
          ) : (
            <Card variant="panel" className="network-inspector-card network-leaderboard-card">
              <div className="network-leaderboard-head">
                <h2 className="network-heading-eyebrow">
                  <Eyebrow as="span">Accounts</Eyebrow>
                </h2>
                {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks inline-flex hit-testing in WebKit */}
                <div className="work-filter-switch" role="group" aria-label="Leaderboard view">
                  <button
                    type="button"
                    className="work-filter-option"
                    aria-pressed={leaderboardTab === "received"}
                    onClick={() => setLeaderboardTab("received")}
                  >
                    Most received
                  </button>
                  <button
                    type="button"
                    className="work-filter-option"
                    aria-pressed={leaderboardTab === "given"}
                    onClick={() => setLeaderboardTab("given")}
                  >
                    Top issuers
                  </button>
                </div>
              </div>

              <div className="network-inspector-scroll">
                {leaderboardTab === "received" ? (
                  filtered.mostRecognized.length === 0 ? (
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
                            <Avatar {...avatarOf(node)} size="sm" />
                            <span className="network-leaderboard-name">{node.displayName}</span>
                            <span className="network-leaderboard-count">{count}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )
                ) : filtered.topIssuers.length === 0 ? (
                  <Text size="body-sm" tone="muted">
                    No issuers in current view.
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
                          <Avatar {...avatarOf(node)} size="sm" />
                          <span className="network-leaderboard-name">{node.displayName}</span>
                          <span className="network-leaderboard-count">{count}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <Text size="body-sm" tone="muted" className="network-side-hint">
                Select an account or line to inspect details. Double-click an account to focus.
              </Text>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
