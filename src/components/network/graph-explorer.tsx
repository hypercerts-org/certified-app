"use client";

// Interactive Network Graph (/graph) explorer: account search, customizable
// trusted-evaluator scope & connection-type filters, focused ego-graph mode,
// clickable leaderboards, and account/connection detail inspectors synced to URL.

import {
  Avatar,
  Banner,
  Button,
  Card,
  Checkbox,
  Eyebrow,
  Input,
  Popover,
  PopoverContent,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { ChevronDown, Graph, Loader, Minimize, Search, X } from "@hypercerts-org/ui-react/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import { GraphCanvas } from "@/components/network/graph-canvas";
import { GraphSelectionInspector } from "@/components/network/graph-inspector";
import {
  buildEdgePeek,
  buildNodePeek,
  DEFAULT_KINDS,
  DEGREE_OPTIONS,
  DIRECTION_OPTIONS,
  getDegreeLabel,
  KIND_META,
  useIsPhoneViewport,
} from "@/components/network/graph-meta";
import { GraphMobileFullscreen } from "@/components/network/graph-mobile-fullscreen";
import { EveryoneWarningBanner, SearchOptionContent } from "@/components/network/graph-mobile-peek";
import { NetworkLoadingStage } from "@/components/network/network-loading-stage";
import { Empty } from "@/components/ui/empty";
import { formatCount } from "@/lib/format";
import {
  filterNetworkGraph,
  GRAPH_BADGE_KINDS,
  type GraphBadgeKind,
  type GraphEdge,
  type GraphFocusDepth,
  type GraphFocusDirection,
  type GraphNode,
  type GraphScopeMode,
  getNeighborhood,
  getPairKey,
  type NetworkGraphData,
} from "@/lib/network/graph-model";
import { getNetworkGraphKindQueryOptions } from "@/lib/query-keys";
import type { Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function shortenDid(did: Did): string {
  return did.length > 22 ? `${did.slice(0, 12)}…${did.slice(-6)}` : did;
}

/** Co-located Suspense fallback matching `/graph`'s 2-row toolbar, canvas stage, and side panel. */
export function GraphExplorerSkeleton() {
  return (
    <NetworkLoadingStage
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
  const hasTrusted = initialData.trustedDids.length > 0;

  const [scope, setScope] = useState<GraphScopeMode>(hasTrusted ? "trusted" : "everyone");
  const [selectedTrustedDids, setSelectedTrustedDids] = useState<Set<Did>>(
    () => new Set(initialData.trustedDids),
  );
  const [trustedMenuOpen, setTrustedMenuOpen] = useState(false);
  const [kinds, setKinds] = useState<Set<GraphBadgeKind>>(() => new Set(DEFAULT_KINDS));
  const [focusRootDid, setFocusRootDid] = useState<Did | null>(null);
  const [focusDepth, setFocusDepth] = useState<GraphFocusDepth>(1);
  const [focusDirection, setFocusDirection] = useState<GraphFocusDirection>("both");
  const [selectedDid, setSelectedDid] = useState<Did | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [leaderboardTab, setLeaderboardTab] = useState<"received" | "given">("received");
  const [hydratedUrl, setHydratedUrl] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const isPhone = useIsPhoneViewport();
  const isMobileFullscreen = fullscreen && isPhone;
  const explorerRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const trustedTriggerRef = useRef<HTMLButtonElement>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);

  // Participation is the largest slice: loaded when it's shown, and fetched
  // ahead when the pointer or focus reaches its toggle, so showing it is
  // quick without every visit downloading it.
  const queryClient = useQueryClient();
  const participationLoaded = initialData.loadedKinds.includes("participation");
  const participationQuery = useQuery(
    getNetworkGraphKindQueryOptions(
      "participation",
      !participationLoaded && kinds.has("participation"),
    ),
  );
  const prefetchParticipation = () => {
    if (!participationLoaded) {
      void queryClient.prefetchQuery(getNetworkGraphKindQueryOptions("participation", true));
    }
  };

  const data = useMemo<NetworkGraphData>(() => {
    const slice = participationQuery.data;
    if (!slice || initialData.loadedKinds.includes(slice.kind)) return initialData;
    const nodeMap = new Map(initialData.nodes.map((node) => [node.did, node]));
    for (const node of slice.nodes) {
      const existing = nodeMap.get(node.did);
      if (!existing) {
        nodeMap.set(node.did, node);
      } else if (!existing.handle && node.handle) {
        nodeMap.set(node.did, { ...existing, handle: node.handle });
      }
    }
    const seenUris = new Set(initialData.edges.map((edge) => edge.uri));
    const mergedEdges = [...initialData.edges];
    for (const edge of slice.edges) {
      if (!seenUris.has(edge.uri)) mergedEdges.push(edge);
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

  // Reset transient fullscreen & overlay states when Next.js <Activity> hides /graph on navigation.
  useIsomorphicLayoutEffect(() => {
    return () => {
      setFullscreen(false);
      setTrustedMenuOpen(false);
      setSearchOpen(false);
    };
  }, []);

  // Lock background scroll and keep site chrome inert whenever fixed-overlay fullscreen is active.
  useEffect(() => {
    if (!fullscreen || document.fullscreenElement === explorerRef.current) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const landmarks = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".site-header, .app-sidebar, .sidebar-toggle-rail, .site-footer, .bottom-nav-wrap",
      ),
    );
    const prevInert = landmarks.map((element) => element.inert);
    for (const element of landmarks) element.inert = true;
    return () => {
      document.body.style.overflow = prevOverflow;
      landmarks.forEach((element, i) => {
        element.inert = prevInert[i] ?? false;
      });
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!fullscreen || isMobileFullscreen) return;
    const onKeyDown = (edge: KeyboardEvent) => {
      if (edge.key === "Escape" && !trustedMenuOpen && !document.fullscreenElement) {
        setFullscreen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [fullscreen, isMobileFullscreen, trustedMenuOpen]);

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
    setTrustedMenuOpen(false);
    setSearchOpen(false);
    if (document.fullscreenElement === target) {
      void document.exitFullscreen().catch(() => setFullscreen(false));
      return;
    }
    if (fullscreen) {
      const restoreToCanvas = isMobileFullscreen;
      setFullscreen(false);
      if (restoreToCanvas) {
        requestAnimationFrame(() => fullscreenButtonRef.current?.focus());
      }
      return;
    }
    // On phones (including short touch landscape), use the fixed 100dvh overlay instead of
    // requestFullscreen() so iOS Safari and Android Chrome behave identically and keyboards work.
    if (isPhone) {
      setFullscreen(true);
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
  }, [fullscreen, isMobileFullscreen, isPhone]);

  // Hydrate deep-linked URL state once on mount (?focus=, ?depth=, ?dir=, ?select=, ?scope=, ?trusted=, ?kinds=).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawScope = params.get("scope");
    if (rawScope === "everyone" || (rawScope === "trusted" && hasTrusted)) {
      setScope(rawScope);
    }
    const rawTrusted = params.get("trusted");
    if (rawTrusted && hasTrusted) {
      const parsed = initialData.trustedDids.filter((did) => rawTrusted.split(",").includes(did));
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
    if (focus && isDid(focus)) {
      setFocusRootDid(focus);
      setSelectedDid(focus);
    } else if (select && isDid(select)) {
      setSelectedDid(select);
      setFocusNonce((node) => node + 1);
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

  const { nodes } = data;
  const allNodesByDid = useMemo(() => new Map(nodes.map((node) => [node.did, node])), [nodes]);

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
          displayName: shortenDid(did),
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

  const toggleTrustedEvaluator = useCallback((did: Did) => {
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
    return getNeighborhood(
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
    (did: Did, options?: { expandScope?: boolean; depth?: GraphFocusDepth }) => {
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

  const focusNode = useCallback((did: Did) => {
    setSelectedEdge(null);
    setSelectedDid(did);
    setFocusNonce((node) => node + 1);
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
    const searchText = search.trim().toLowerCase();
    if (!searchText) return [];
    const matchesNode = (node: GraphNode) =>
      node.displayName.toLowerCase().includes(searchText) ||
      (node.handle?.toLowerCase().includes(searchText) ?? false) ||
      node.did.toLowerCase().includes(searchText);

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
    const outgoing = filtered.edges.filter((edge) => edge.issuerDid === selectedDid);
    const incoming = filtered.edges.filter((edge) => edge.subjectDid === selectedDid);
    const mutualDids = new Set<Did>();
    for (const edge of outgoing) {
      if (filtered.mutualPairs.has(getPairKey(edge.issuerDid, edge.subjectDid))) {
        mutualDids.add(edge.subjectDid);
      }
    }
    return { node, metric, fullMetric, outgoing, incoming, mutualDids };
  }, [selectedDid, nodeByDid, filtered, neighborhood, focusRootDid, baseFiltered]);

  const activeSelectedDid = selectedDetails?.node.did ?? null;
  const isEdgeShown = filtered.edges.some((edge) => edge.uri === selectedEdge?.uri);
  const activeEdge = isEdgeShown ? selectedEdge : null;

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
    const defaultKindsParam = [...DEFAULT_KINDS].sort().join(",");
    if (sortedKinds !== defaultKindsParam) params.set("kinds", sortedKinds);
    if (focusRootDid) {
      params.set("focus", focusRootDid);
      if (focusDepth !== 1) params.set("depth", String(focusDepth));
      if (focusDirection !== "both") params.set("dir", focusDirection);
    } else if (activeSelectedDid) {
      params.set("select", activeSelectedDid);
    }
    const query = params.toString();
    const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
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
  const defaultScope: GraphScopeMode = hasTrusted ? "trusted" : "everyone";
  const hasNonDefaultFilters =
    scope !== defaultScope ||
    (scope === "trusted" && selectedTrustedDids.size < data.trustedDids.length) ||
    kinds.size !== DEFAULT_KINDS.length ||
    DEFAULT_KINDS.some((k) => !kinds.has(k));

  const trustedEvaluatorsBody = hasTrusted ? (
    <div className="network-trusted-panel-body">
      <div className="network-trusted-panel-head">
        <Text as="p" size="body-sm" tone="ink" className="network-trusted-panel-title">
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
          const label = node.displayName.startsWith("did:") ? shortenDid(did) : node.displayName;
          return (
            <li key={did} className="network-trusted-item">
              <Checkbox
                align="center"
                checked={checked}
                onChange={() => toggleTrustedEvaluator(did)}
                label={
                  <span className="network-trusted-label">
                    <Avatar {...toAvatarProps(node)} size="sm" />
                    <span className="network-trusted-row-copy">
                      <span className="network-trusted-row-name">{label}</span>
                      <span className="network-trusted-row-meta">
                        {node.handle ? `@${node.handle}` : shortenDid(did)}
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
  ) : null;

  const connectionChipsBar = (
    /* biome-ignore lint/a11y/useSemanticElements: fieldset breaks flex wrap chip bar layout in WebKit */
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
            onPointerEnter={kind === "participation" ? prefetchParticipation : undefined}
            onFocus={kind === "participation" ? prefetchParticipation : undefined}
          >
            {loading ? (
              <Loader size={12} className="network-spin" aria-hidden />
            ) : (
              <span
                className={`network-swatch network-swatch-line ${meta.toneClass}${meta.dashed ? " network-swatch-dashed" : ""}`}
                aria-hidden
              />
            )}
            <span className="network-kind-label">{meta.label}</span>
            {loaded && (
              <span className="network-kind-count">({formatCount(kindCounts[kind])})</span>
            )}
          </button>
        );
      })}
    </div>
  );

  const renderFocusControls = (compact: boolean) =>
    neighborhood ? (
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
                aria-label={`${opt.label}, ${formatCount(count)} accounts`}
                disabled={disabled}
                onClick={() => setFocusDepth(opt.value)}
              >
                <span>{compact ? getDegreeLabel(opt.value) : opt.label}</span>
                <span className="network-degree-count">{formatCount(count)}</span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  const selectedNodePeek = selectedDetails
    ? buildNodePeek(
        selectedDetails.node,
        selectedDetails.metric,
        neighborhood?.hopByDid.get(selectedDetails.node.did),
        focusRootDid === selectedDetails.node.did,
      )
    : null;

  const selectedEdgePeek = activeEdge
    ? buildEdgePeek(
        activeEdge,
        nodeByDid.get(activeEdge.issuerDid),
        nodeByDid.get(activeEdge.subjectDid),
        shortenDid,
      )
    : null;

  const renderLeaderboardBody = (inSheet: boolean, onPickedAccount?: () => void) => {
    const entries = leaderboardTab === "received" ? filtered.mostRecognized : filtered.topIssuers;
    const list =
      entries.length === 0 ? (
        <Text size="body-sm" tone="muted">
          {leaderboardTab === "received"
            ? "No accounts in current view."
            : "No issuers in current view."}
        </Text>
      ) : (
        <ol className="network-leaderboard-list">
          {entries.map(({ node, count }) => (
            <li key={node.did}>
              <button
                type="button"
                className="network-leaderboard-row"
                onClick={() => {
                  focusNode(node.did);
                  onPickedAccount?.();
                }}
              >
                <Avatar {...toAvatarProps(node)} size="sm" />
                <span className="network-leaderboard-name">{node.displayName}</span>
                <span className="network-leaderboard-count">{count}</span>
              </button>
            </li>
          ))}
        </ol>
      );

    const content = (
      <>
        <div className="network-leaderboard-head">
          {!inSheet && (
            <h2 className="network-heading-eyebrow">
              <Eyebrow as="span">Accounts</Eyebrow>
            </h2>
          )}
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
        {inSheet ? list : <div className="network-inspector-scroll">{list}</div>}
        {!inSheet && (
          <Text size="body-sm" tone="muted" className="network-side-hint">
            Select an account or line to inspect details. Double-click an account to focus.
          </Text>
        )}
      </>
    );

    return inSheet ? <div className="network-sheet-inspector">{content}</div> : content;
  };

  const renderInspector = (inSheet: boolean, onFocusedAccount?: () => void) => (
    <GraphSelectionInspector
      selectedDetails={selectedDetails}
      activeEdge={activeEdge}
      focusRootDid={focusRootDid}
      focusDirection={focusDirection}
      hopByDid={neighborhood?.hopByDid ?? null}
      nodeByDid={nodeByDid}
      inSheet={inSheet}
      onCloseNode={() => setSelectedDid(null)}
      onCloseEdge={() => setSelectedEdge(null)}
      onFocusAccount={(did) => {
        focusAccount(did);
        onFocusedAccount?.();
      }}
      onFocusNode={focusNode}
    />
  );

  return (
    <div
      ref={explorerRef}
      className="network-explorer"
      data-fullscreen={fullscreen || undefined}
      data-mobile-fullscreen={isMobileFullscreen || undefined}
      data-has-banner={
        showEveryoneWarning || activeTruncatedKinds.length > 0 || showParticipationError
          ? "true"
          : undefined
      }
      data-focused={neighborhood ? "true" : undefined}
    >
      {!isMobileFullscreen && activeTruncatedKinds.length > 0 && (
        <Banner tone="info">
          Showing the most recent{" "}
          {activeTruncatedKinds.map((k) => KIND_META[k].label.toLowerCase()).join(", ")}
          {kinds.has("endorsement") ? " (all endorsements are included)." : "."}
        </Banner>
      )}

      {!isMobileFullscreen && (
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
                  showSearchList && activeResultIndex >= 0 && searchMatches[activeResultIndex]
                    ? `graph-search-option-${activeResultIndex}`
                    : undefined
                }
                aria-autocomplete="list"
                value={search}
                placeholder="Search accounts…"
                aria-label="Search accounts to explore connections"
                className="network-search-input"
                onFocus={() => setSearchOpen(true)}
                onBlur={(edge) => {
                  if (searchWrapRef.current?.contains(edge.relatedTarget as Node | null)) return;
                  setSearchOpen(false);
                  setActiveResultIndex(-1);
                }}
                onKeyDown={(edge) => {
                  if (!showSearchList) return;
                  if (edge.key === "ArrowDown") {
                    edge.preventDefault();
                    setActiveResultIndex((prev) =>
                      searchMatches.length === 0 ? -1 : (prev + 1) % searchMatches.length,
                    );
                  } else if (edge.key === "ArrowUp") {
                    edge.preventDefault();
                    setActiveResultIndex((prev) =>
                      searchMatches.length === 0
                        ? -1
                        : (prev - 1 + searchMatches.length) % searchMatches.length,
                    );
                  } else if (edge.key === "Enter" && searchMatches.length > 0) {
                    edge.preventDefault();
                    const picked = searchMatches[Math.max(activeResultIndex, 0)];
                    if (picked) {
                      focusAccount(picked.node.did, { expandScope: picked.outsideTrusted });
                      setActiveResultIndex(-1);
                    }
                  } else if (edge.key === "Escape") {
                    edge.stopPropagation();
                    setSearchOpen(false);
                    setActiveResultIndex(-1);
                  }
                }}
                onChange={(edge) => {
                  setSearch(edge.target.value);
                  setSearchOpen(true);
                  setActiveResultIndex(-1);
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
                    searchMatches.map(({ node, connections, outsideTrusted }, index) => (
                      <button
                        key={node.did}
                        id={`graph-search-option-${index}`}
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={index === activeResultIndex}
                        className="network-search-option"
                        data-active={index === activeResultIndex || undefined}
                        onMouseEnter={() => setActiveResultIndex(index)}
                        onMouseDown={(edge) => {
                          edge.preventDefault();
                          focusAccount(node.did, { expandScope: outsideTrusted });
                          setActiveResultIndex(-1);
                        }}
                        onClick={() => {
                          focusAccount(node.did, { expandScope: outsideTrusted });
                          setActiveResultIndex(-1);
                        }}
                      >
                        <SearchOptionContent
                          node={node}
                          connections={connections}
                          outsideTrusted={outsideTrusted}
                        />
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
                    {trustedEvaluatorsBody}
                  </PopoverContent>
                </Popover>
              )}
              {fullscreen && (
                <Button type="button" variant="secondary" size="sm" onClick={toggleFullscreen}>
                  <Minimize size={14} aria-hidden />
                  Exit full screen
                </Button>
              )}
            </div>
          </div>

          {/* Edge-kind filter chips (shares Tier-2 .feed-kind-bar pattern with /feed) */}
          {connectionChipsBar}
        </div>
      )}

      {!isMobileFullscreen && showEveryoneWarning && (
        <EveryoneWarningBanner onSelectTrusted={() => setScope("trusted")} />
      )}

      {!isMobileFullscreen && showParticipationError && (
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

      {!isMobileFullscreen && isLoadingParticipation && (
        <div className="network-inline-loading" role="status" aria-live="polite">
          <div className="network-loading-bar-track network-loading-bar-inline" aria-hidden="true">
            <div className="network-loading-bar-sweep" />
          </div>
          <Text size="body-sm" tone="muted">
            Loading participation…
          </Text>
        </div>
      )}

      {!isMobileFullscreen && neighborhood && focusRootNode && (
        <section className="network-focus-bar" aria-label="Focused account connections">
          <button
            type="button"
            className="network-focus-identity"
            onClick={() => {
              setSelectedEdge(null);
              setSelectedDid(focusRootNode.did);
            }}
          >
            <Avatar {...toAvatarProps(focusRootNode)} size="sm" />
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

          {renderFocusControls(false)}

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
                icon={Graph}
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
              hideFullscreenButton={isMobileFullscreen}
              fullscreenButtonRef={fullscreenButtonRef}
              onToggleFullscreen={toggleFullscreen}
              onSelectNode={setSelectedDid}
              onFocusNode={focusAccount}
              onSelectEdge={setSelectedEdge}
            />
          )}
        </Card>

        {!isMobileFullscreen && (
          <aside className="network-side-panel" aria-label="Graph details">
            {selectedDetails || activeEdge ? (
              <Card variant="panel" className="network-inspector-card">
                {renderInspector(false)}
              </Card>
            ) : (
              <Card variant="panel" className="network-inspector-card network-leaderboard-card">
                {renderLeaderboardBody(false)}
              </Card>
            )}
          </aside>
        )}
      </div>

      {isMobileFullscreen && (
        <GraphMobileFullscreen
          explorerRef={explorerRef}
          summary={{
            nodeCount: filtered.nodes.length,
            edgeCount: filtered.edges.length,
            scope,
            onScopeChange: setScope,
            hasTrusted,
            selectedTrustedCount: selectedTrustedDids.size,
            totalTrustedCount: data.trustedDids.length,
            hasNonDefaultFilters,
            activeKinds: GRAPH_BADGE_KINDS.filter((k) => kinds.has(k)).map((kind) => ({
              kind,
              toneClass: KIND_META[kind].toneClass,
            })),
            showEveryoneWarning,
            isLoadingParticipation,
            showParticipationError,
            onRetryParticipation: () => void participationQuery.refetch(),
          }}
          focus={{
            rootNode: neighborhood ? focusRootNode : null,
            depth: focusDepth,
            onClear: clearFocus,
          }}
          searchState={{
            value: search,
            onChange: setSearch,
            matches: searchMatches,
            quickJump: filtered.mostRecognized.slice(0, 5),
            onPickAccount: (did, outsideTrusted) =>
              focusAccount(did, { expandScope: outsideTrusted }),
          }}
          selection={{
            nodePeek: selectedNodePeek,
            edgePeek: selectedEdgePeek,
            onClear: () => {
              setSelectedDid(null);
              setSelectedEdge(null);
            },
            onFocusAccount: focusAccount,
          }}
          panels={{
            trustedEvaluators: trustedEvaluatorsBody,
            connectionChips: connectionChipsBar,
            focusControls: renderFocusControls(true),
            renderLeaderboard: (onPicked) => renderLeaderboardBody(true, onPicked),
            renderInspector: (onFocused) => renderInspector(true, onFocused),
          }}
          onExitFullscreen={toggleFullscreen}
        />
      )}
    </div>
  );
}
