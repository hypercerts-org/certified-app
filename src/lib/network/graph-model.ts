// Pure graph model, filtering, trust-BFS, statistics, and force-directed layout
// for the Network Graph (/graph). Kept framework-free so both server/client and
// unit tests share the exact same trust & ranking rules.

import type { AtUri, Did } from "@/lib/records/identifiers";
import { isDid } from "@/lib/records/validate";

export const GRAPH_BADGE_KINDS = ["endorsement", "award", "recognition", "participation"] as const;

export type GraphBadgeKind = (typeof GRAPH_BADGE_KINDS)[number];

export type GraphScopeMode = "trusted" | "everyone";
export type GraphFocusDepth = 1 | 2 | 3;
export type GraphFocusDirection = "both" | "outgoing" | "incoming";

export type GraphNode = {
  did: Did;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export type GraphEdge = {
  uri: AtUri;
  badgeUri: AtUri | null;
  badgeTitle: string | null;
  issuerDid: Did;
  subjectDid: Did;
  kind: GraphBadgeKind;
  note: string | null;
  dateLabel: string | null;
  time: number;
};

export type NetworkGraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  trustedDids: Did[];
  /** Badge kinds already loaded in `edges` (others can be fetched on demand). */
  loadedKinds: GraphBadgeKind[];
  /** Badge kinds whose full history exceeded the per-kind fetch cap (never endorsements unless >20k). */
  truncatedKinds: GraphBadgeKind[];
};

export type GraphFilterOptions = {
  scope: GraphScopeMode;
  kinds: ReadonlySet<GraphBadgeKind>;
  /** Optional subset of `data.trustedDids` to seed trusted-evaluator reachability. Omit to include all. */
  activeTrustedDids?: ReadonlySet<Did>;
};

type NeighborhoodCounts = {
  1: number;
  2: number;
  3: number;
};

export type NeighborhoodResult = {
  graph: FilteredGraph;
  rootDid: Did;
  depth: GraphFocusDepth;
  direction: GraphFocusDirection;
  /** Hop distance from `rootDid` for every node in `graph.nodes` (0 = root). */
  hopByDid: Map<Did, number>;
  /** Number of distinct accounts at each exact degree (1st, 2nd, 3rd) for the active direction. */
  countsByDegree: NeighborhoodCounts;
};

export type FocusLayoutOptions = {
  rootDid: Did;
  hopByDid: ReadonlyMap<Did, number>;
};
export type GraphNodeMetrics = {
  did: Did;
  inDegree: number;
  outDegree: number;
  totalDegree: number;
  mutualCount: number;
  trusted: boolean;
};

export type FilteredGraph = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  metrics: Map<Did, GraphNodeMetrics>;
  /** Undirected pair key (`a|b` sorted) for pairs with visible edges in both directions. */
  mutualPairs: Set<string>;
  stats: {
    endorsements: number;
    otherBadges: number;
    accounts: number;
    mutualPairs: number;
    reciprocityPct: number;
  };
  topIssuers: { node: GraphNode; count: number }[];
  mostRecognized: { node: GraphNode; count: number }[];
};

export function getPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Computes outward directed reachability from `trustedDids` over `edges`.
 * Any account reachable in 0+ directed hops (issuer -> subject) is included.
 */
function getTrustedReachableDids(
  edges: readonly GraphEdge[],
  trustedDids: readonly Did[],
): Set<Did> {
  const adjacency = new Map<Did, Did[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.issuerDid);
    if (list) list.push(edge.subjectDid);
    else adjacency.set(edge.issuerDid, [edge.subjectDid]);
  }
  const visited = new Set<Did>();
  const queue: Did[] = [];
  for (const did of trustedDids) {
    if (!visited.has(did)) {
      visited.add(did);
      queue.push(did);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const next = adjacency.get(current);
    if (!next) continue;
    for (const target of next) {
      if (!visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
  }
  return visited;
}

function buildSubgraph(
  edges: GraphEdge[],
  nodeMap: ReadonlyMap<Did, GraphNode>,
  trustedSet: ReadonlySet<Did>,
  requiredDids: readonly Did[] = [],
): FilteredGraph {
  // Identify mutual pairs across the visible directed edges.
  const directedPairs = new Set<string>();
  for (const edge of edges) {
    directedPairs.add(`${edge.issuerDid}>${edge.subjectDid}`);
  }
  const mutualPairs = new Set<string>();
  for (const edge of edges) {
    if (directedPairs.has(`${edge.subjectDid}>${edge.issuerDid}`)) {
      mutualPairs.add(getPairKey(edge.issuerDid, edge.subjectDid));
    }
  }

  // Collect active nodes and per-node metrics (using distinct directed pairs for reciprocity,
  // and total visible edges for counts so rankings match every visible line).
  const metrics = new Map<Did, GraphNodeMetrics>();
  const ensureMetric = (did: Did) => {
    let m = metrics.get(did);
    if (!m) {
      m = {
        did,
        inDegree: 0,
        outDegree: 0,
        totalDegree: 0,
        mutualCount: 0,
        trusted: trustedSet.has(did),
      };
      metrics.set(did, m);
    }
    return m;
  };

  for (const did of requiredDids) ensureMetric(did);

  let endorsements = 0;
  let otherBadges = 0;
  const visibleUndirectedPairs = new Set<string>();

  for (const edge of edges) {
    if (edge.kind === "endorsement") endorsements++;
    else otherBadges++;

    const issuer = ensureMetric(edge.issuerDid);
    const subject = ensureMetric(edge.subjectDid);
    issuer.outDegree++;
    issuer.totalDegree++;
    subject.inDegree++;
    subject.totalDegree++;

    visibleUndirectedPairs.add(getPairKey(edge.issuerDid, edge.subjectDid));
  }

  for (const key of mutualPairs) {
    if (!visibleUndirectedPairs.has(key)) continue;
    const [a, b] = key.split("|").filter(isDid);
    const ma = metrics.get(a);
    const mb = metrics.get(b);
    if (ma) ma.mutualCount++;
    if (mb) mb.mutualCount++;
  }

  const visibleMutualCount = [...mutualPairs].filter((k) => visibleUndirectedPairs.has(k)).length;
  const reciprocityPct =
    visibleUndirectedPairs.size > 0
      ? Math.round((visibleMutualCount / visibleUndirectedPairs.size) * 100)
      : 0;

  const nodes: GraphNode[] = [];
  for (const did of metrics.keys()) {
    const existing = nodeMap.get(did);
    nodes.push(
      existing ?? {
        did,
        handle: null,
        displayName: did,
        avatarUrl: null,
        isOrganization: false,
      },
    );
  }

  // Sort deterministically by degree desc so layout seeding & leaderboards are stable.
  nodes.sort((a, b) => {
    const dm = (metrics.get(b.did)?.totalDegree ?? 0) - (metrics.get(a.did)?.totalDegree ?? 0);
    return dm !== 0 ? dm : a.did.localeCompare(b.did);
  });

  const topIssuers = nodes
    .map((node) => ({ node, count: metrics.get(node.did)?.outDegree ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.node.displayName.localeCompare(b.node.displayName))
    .slice(0, 8);

  const mostRecognized = nodes
    .map((node) => ({ node, count: metrics.get(node.did)?.inDegree ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.node.displayName.localeCompare(b.node.displayName))
    .slice(0, 8);

  return {
    nodes,
    edges,
    metrics,
    mutualPairs,
    stats: {
      endorsements,
      otherBadges,
      accounts: nodes.length,
      mutualPairs: visibleMutualCount,
      reciprocityPct,
    },
    topIssuers,
    mostRecognized,
  };
}

/**
 * Filters the network graph by badge kinds and trusted-evaluator scope, then
 * computes consistent per-node metrics, mutual pairs, reciprocity, and
 * leaderboards over the visible edges.
 */
export function filterNetworkGraph(
  data: NetworkGraphData,
  options: GraphFilterOptions,
): FilteredGraph {
  const trustedSet = new Set(data.trustedDids);
  const nodeMap = new Map(data.nodes.map((node) => [node.did, node]));

  // 1. Filter by selected badge kinds (ignoring self-loops).
  let edges = data.edges.filter(
    (edge) => edge.issuerDid !== edge.subjectDid && options.kinds.has(edge.kind),
  );

  // 2. Apply trusted-evaluator reachability scope when trusted DIDs are available.
  if (options.scope === "trusted" && trustedSet.size > 0) {
    const activeDids = options.activeTrustedDids;
    const seedDids = activeDids
      ? data.trustedDids.filter((did) => activeDids.has(did))
      : data.trustedDids;
    if (seedDids.length === 0) {
      return buildSubgraph([], nodeMap, trustedSet);
    }
    const reachable = getTrustedReachableDids(edges, seedDids);
    edges = edges.filter((edge) => reachable.has(edge.issuerDid) && reachable.has(edge.subjectDid));
  }

  return buildSubgraph(edges, nodeMap, trustedSet);
}

/**
 * Extracts the k-hop neighborhood (1st, 2nd, or 3rd degree) around `rootDid`
 * from a scoped `FilteredGraph` following `direction`:
 * - `"both"`: undirected (given & received)
 * - `"outgoing"`: forward endorsement chain (who root endorsed → who those endorsed → …)
 * - `"incoming"`: reverse endorsement chain (who endorsed root ← who endorsed those ← …)
 * Always computes exact account counts at every degree (1, 2, 3) for the active direction.
 * Returns `null` only when `rootDid` is absent from both `base` and `fallbackNode`.
 */
export function getNeighborhood(
  base: FilteredGraph,
  rootDid: Did,
  depth: GraphFocusDepth,
  direction: GraphFocusDirection = "both",
  trustedDids: readonly Did[] = [],
  fallbackNode?: GraphNode,
): NeighborhoodResult | null {
  const nodeMap = new Map(base.nodes.map((node) => [node.did, node]));
  if (!nodeMap.has(rootDid)) {
    if (!fallbackNode) return null;
    nodeMap.set(rootDid, fallbackNode);
  }

  // Build adjacency according to the selected traversal direction.
  const adjacency = new Map<Did, Set<Did>>();
  const addAdj = (from: Did, to: Did) => {
    let set = adjacency.get(from);
    if (!set) {
      set = new Set();
      adjacency.set(from, set);
    }
    set.add(to);
  };
  for (const edge of base.edges) {
    if (direction === "both" || direction === "outgoing") {
      addAdj(edge.issuerDid, edge.subjectDid);
    }
    if (direction === "both" || direction === "incoming") {
      addAdj(edge.subjectDid, edge.issuerDid);
    }
  }

  // BFS up to 3 hops so degree counts are always accurate regardless of selected depth.
  const allHops = new Map<Did, number>([[rootDid, 0]]);
  const queue: Did[] = [rootDid];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const distance = allHops.get(current) ?? 0;
    if (distance >= 3) continue;
    const neighbors = adjacency.get(current);
    if (!neighbors) continue;
    for (const next of neighbors) {
      if (!allHops.has(next)) {
        allHops.set(next, distance + 1);
        queue.push(next);
      }
    }
  }

  const countsByDegree: NeighborhoodCounts = { 1: 0, 2: 0, 3: 0 };
  const hopByDid = new Map<Did, number>();
  for (const [did, hop] of allHops) {
    if (hop === 1 || hop === 2 || hop === 3) countsByDegree[hop]++;
    if (hop <= depth) hopByDid.set(did, hop);
  }

  const subEdges = base.edges.filter((edge) => {
    const fromHop = hopByDid.get(edge.issuerDid);
    const toHop = hopByDid.get(edge.subjectDid);
    if (fromHop === undefined || toHop === undefined) return false;
    if (direction === "outgoing") {
      // Follow outward chain (0->1, 1->1, 1->2, 2->2, 2->3, 3->3), excluding back-edges into root.
      return toHop > 0 && fromHop <= toHop;
    }
    if (direction === "incoming") {
      // Follow inward chain (1->0, 1->1, 2->1, 2->2, 3->2, 3->3), excluding outward edges from root.
      return fromHop > 0 && toHop <= fromHop;
    }
    return true;
  });
  const trustedSet = new Set(trustedDids);
  for (const [did, metric] of base.metrics) {
    if (metric.trusted) trustedSet.add(did);
  }

  const graph = buildSubgraph(subEdges, nodeMap, trustedSet, [rootDid]);
  return { graph, rootDid, depth, direction, hopByDid, countsByDegree };
}

// ---------------------------------------------------------------------------
// Deterministic lightweight 2D force simulation (zero third-party deps)
// ---------------------------------------------------------------------------

export type SimNode = {
  did: Did;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  degree: number;
  pinned?: boolean;
};

export type SimEdge = {
  sourceIndex: number;
  targetIndex: number;
};

function getNodeRadius(degree: number): number {
  return Math.min(24, 11 + Math.sqrt(Math.max(1, degree)) * 2.5);
}

/** Target concentric ring radii for 1st, 2nd, and 3rd degree nodes in focused ego-graph mode. */
export function getFocusRingRadii(hopByDid: ReadonlyMap<string, number>): {
  1: number;
  2: number;
  3: number;
} {
  let c1 = 0;
  let c2 = 0;
  let c3 = 0;
  for (const hop of hopByDid.values()) {
    if (hop === 1) c1++;
    else if (hop === 2) c2++;
    else if (hop === 3) c3++;
  }
  const r1 = Math.round(Math.max(165, Math.min(340, (c1 * 78) / (2 * Math.PI))));
  const r2 = Math.round(Math.max(r1 + 170, Math.min(r1 + 360, (c2 * 68) / (2 * Math.PI))));
  const r3 = Math.round(Math.max(r2 + 175, Math.min(r2 + 380, (c3 * 64) / (2 * Math.PI))));
  return { 1: r1, 2: r2, 3: r3 };
}

/** Deterministic seed (golden-angle phyllotaxis for full graph, concentric rings for focused account). */
export function createSimulation(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  metrics: ReadonlyMap<string, GraphNodeMetrics>,
  focus?: FocusLayoutOptions,
): { simNodes: SimNode[]; simEdges: SimEdge[] } {
  const indexByDid = new Map<string, number>();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spacing = 78;

  let simNodes: SimNode[];
  if (focus) {
    const rings = getFocusRingRadii(focus.hopByDid);
    const byHop: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [], 3: [] };
    for (const node of nodes) {
      const hop = focus.hopByDid.get(node.did) ?? 1;
      (byHop[Math.min(3, Math.max(0, hop))] ?? byHop[1]).push(node);
    }

    const positionByDid = new Map<string, { x: number; y: number }>();
    positionByDid.set(focus.rootDid, { x: 0, y: 0 });
    for (const hop of [1, 2, 3] as const) {
      const list = byHop[hop];
      const r = rings[hop];
      const offset =
        hop === 1 ? -Math.PI / 2 : hop === 2 ? -Math.PI / 2 + 0.28 : -Math.PI / 2 - 0.22;
      for (let i = 0; i < list.length; i++) {
        const theta = offset + (i / Math.max(1, list.length)) * Math.PI * 2;
        positionByDid.set(list[i].did, { x: Math.cos(theta) * r, y: Math.sin(theta) * r });
      }
    }

    simNodes = nodes.map((node, i) => {
      indexByDid.set(node.did, i);
      const degree = metrics.get(node.did)?.totalDegree ?? 1;
      const isRoot = node.did === focus.rootDid;
      const position = positionByDid.get(node.did) ?? { x: 0, y: 0 };
      return {
        did: node.did,
        x: position.x,
        y: position.y,
        vx: 0,
        vy: 0,
        radius: isRoot ? Math.max(24, getNodeRadius(degree) + 3) : getNodeRadius(degree),
        degree,
      };
    });
  } else {
    simNodes = nodes.map((node, i) => {
      indexByDid.set(node.did, i);
      const degree = metrics.get(node.did)?.totalDegree ?? 1;
      const r = i === 0 ? 0 : spacing * Math.sqrt(i);
      const theta = i * goldenAngle;
      return {
        did: node.did,
        x: Math.cos(theta) * r,
        y: Math.sin(theta) * r,
        vx: 0,
        vy: 0,
        radius: getNodeRadius(degree),
        degree,
      };
    });
  }

  // Deduplicate parallel edges for physics stability.
  const seen = new Set<string>();
  const simEdges: SimEdge[] = [];
  for (const edge of edges) {
    const s = indexByDid.get(edge.issuerDid);
    const t = indexByDid.get(edge.subjectDid);
    if (s === undefined || t === undefined || s === t) continue;
    const key = s < t ? `${s}:${t}` : `${t}:${s}`;
    if (seen.has(key)) continue;
    seen.add(key);
    simEdges.push({ sourceIndex: s, targetIndex: t });
  }

  return { simNodes, simEdges };
}

/**
 * Advances one force-directed iteration with balanced Coulomb repulsion,
 * spring links, gentle centering (or concentric degree rings in focus mode),
 * and direct collision separation so nodes stay airy and edges remain legible.
 */
export function stepSimulation(
  simNodes: SimNode[],
  simEdges: readonly SimEdge[],
  alpha: number,
  focus?: FocusLayoutOptions,
): void {
  const n = simNodes.length;
  if (n === 0 || alpha < 0.001) return;

  const charge = 9_500;
  const linkDistance = 175;
  const linkStrength = 0.045;
  const gravity = 0.0045;
  const minPad = 38;

  // 1. Repulsion & collision separation.
  // For small graphs (<= 280 nodes), compute all-pairs repulsion directly.
  // For larger graphs, bucket nodes into a spatial grid of cell size `cutoff`
  // so repulsion stays linear in local neighborhood density instead of O(n²).
  const cutoff = 780;
  const cutoffSq = cutoff * cutoff;
  const applyPair = (i: number, j: number) => {
    const a = simNodes[i];
    const b = simNodes[j];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let distanceSquared = dx * dx + dy * dy;
    if (n > 280 && distanceSquared > cutoffSq) return;
    if (distanceSquared < 1) {
      dx = ((i + j) % 2 === 0 ? 1 : -1) * 1.2;
      dy = ((i * 3 + j) % 2 === 0 ? 1 : -1) * 1.2;
      distanceSquared = dx * dx + dy * dy;
    }
    const distance = Math.sqrt(distanceSquared);
    const ux = dx / distance;
    const uy = dy / distance;

    const force = (charge * alpha) / (distanceSquared + 400);
    const fx = ux * force;
    const fy = uy * force;
    if (!a.pinned) {
      a.vx -= fx;
      a.vy -= fy;
    }
    if (!b.pinned) {
      b.vx += fx;
      b.vy += fy;
    }

    // Direct collision separation guarantees visible edges & zero node piling.
    const minSep = a.radius + b.radius + minPad;
    if (distance < minSep) {
      const push = (minSep - distance) * 0.42;
      if (!a.pinned && !b.pinned) {
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      } else if (!a.pinned) {
        a.x -= ux * push * 2;
        a.y -= uy * push * 2;
      } else if (!b.pinned) {
        b.x += ux * push * 2;
        b.y += uy * push * 2;
      }
    }
  };

  if (n <= 280) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) applyPair(i, j);
    }
  } else {
    const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
    const cells = new Map<string, { cx: number; cy: number; indices: number[] }>();
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(simNodes[i].x / cutoff);
      const cy = Math.floor(simNodes[i].y / cutoff);
      const key = cellKey(cx, cy);
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = { cx, cy, indices: [] };
        cells.set(key, bucket);
      }
      bucket.indices.push(i);
    }
    const neighborOffsets: readonly [number, number][] = [
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
    ];
    for (const bucket of cells.values()) {
      const list = bucket.indices;
      for (let a = 0; a < list.length; a++) {
        for (let b = a + 1; b < list.length; b++) applyPair(list[a], list[b]);
      }
      for (const [ox, oy] of neighborOffsets) {
        const other = cells.get(cellKey(bucket.cx + ox, bucket.cy + oy));
        if (!other) continue;
        const otherList = other.indices;
        for (let a = 0; a < list.length; a++) {
          for (let b = 0; b < otherList.length; b++) applyPair(list[a], otherList[b]);
        }
      }
    }
  }

  // 2. Link springs (scaled slightly by connected radii so hubs have extra room).
  for (const edge of simEdges) {
    const a = simNodes[edge.sourceIndex];
    const b = simNodes[edge.targetIndex];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.sqrt(dx * dx + dy * dy) || 1;
    const desired = linkDistance + a.radius + b.radius;
    const diff = (distance - desired) * linkStrength * alpha;
    const fx = (dx / distance) * diff;
    const fy = (dy / distance) * diff;
    if (!a.pinned) {
      a.vx += fx;
      a.vy += fy;
    }
    if (!b.pinned) {
      b.vx -= fx;
      b.vy -= fy;
    }
  }

  // 3. Centering (or concentric degree ring pull in focus mode) + velocity damping.
  const focusRings = focus ? getFocusRingRadii(focus.hopByDid) : null;
  const focusRingPull = 0.16;

  for (const node of simNodes) {
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    if (focus && focusRings) {
      const hop = focus.hopByDid.get(node.did) ?? 1;
      if (hop === 0) {
        // Keep the focused account anchored cleanly at the center of its degree rings.
        node.x = 0;
        node.y = 0;
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      const targetR = focusRings[hop === 1 ? 1 : hop === 2 ? 2 : 3];
      const currentR = Math.sqrt(node.x * node.x + node.y * node.y) || 1;
      const pull = (targetR - currentR) * focusRingPull * alpha;
      node.vx += (node.x / currentR) * pull;
      node.vy += (node.y / currentR) * pull;
    } else {
      node.vx -= node.x * gravity * alpha;
      node.vy -= node.y * gravity * alpha;
    }

    node.vx *= 0.8;
    node.vy *= 0.8;
    const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
    if (speed > 42) {
      node.vx = (node.vx / speed) * 42;
      node.vy = (node.vy / speed) * 42;
    }
    node.x += node.vx;
    node.y += node.vy;
  }
}

/** Runs a deterministic warm-up so the initial frame opens settled and spacious. */
export function settleSimulation(
  simNodes: SimNode[],
  simEdges: readonly SimEdge[],
  ticks?: number,
  focus?: FocusLayoutOptions,
): void {
  const count = ticks ?? (simNodes.length > 350 ? 75 : 130);
  let alpha = 1;
  for (let i = 0; i < count; i++) {
    stepSimulation(simNodes, simEdges, alpha, focus);
    alpha *= 0.97;
  }
}
