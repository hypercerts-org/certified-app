// Pure graph model, filtering, trust-BFS, statistics, and force-directed layout
// for the Network Graph (/graph). Kept framework-free so both server/client and
// unit tests share the exact same trust & ranking rules.

export const GRAPH_BADGE_KINDS = [
  "endorsement",
  "award",
  "recognition",
  "certification",
  "participation",
] as const;

export type GraphBadgeKind = (typeof GRAPH_BADGE_KINDS)[number];

export type GraphLayoutMode = "network" | "radial" | "spread";
export type GraphScopeMode = "trusted" | "everyone";

export type GraphNode = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export type GraphEdge = {
  uri: string;
  badgeUri: string | null;
  badgeTitle: string | null;
  issuerDid: string;
  subjectDid: string;
  kind: GraphBadgeKind;
  note: string | null;
  date: string | null;
  time: number;
};

export type NetworkGraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  trustedDids: string[];
  /** Badge kinds already loaded in `edges` (others can be fetched on demand). */
  loadedKinds: GraphBadgeKind[];
  /** Badge kinds whose full history exceeded the per-kind fetch cap (never endorsements unless >20k). */
  truncatedKinds: GraphBadgeKind[];
};

export type GraphFilterOptions = {
  scope: GraphScopeMode;
  kinds: ReadonlySet<GraphBadgeKind>;
  mutualOnly: boolean;
};

export type GraphNodeMetrics = {
  did: string;
  inDegree: number;
  outDegree: number;
  totalDegree: number;
  mutualCount: number;
  trusted: boolean;
};

export type FilteredGraph = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  metrics: Map<string, GraphNodeMetrics>;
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

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function normalizeBadgeKind(raw: string | null | undefined): GraphBadgeKind {
  const value = raw?.trim().toLowerCase() ?? "";
  if (value === "endorsement") return "endorsement";
  if (value === "award") return "award";
  if (value === "recognition") return "recognition";
  if (value === "certification") return "certification";
  if (value === "participation") return "participation";
  return "recognition";
}

/**
 * Computes outward directed reachability from `trustedDids` over `edges`.
 * Any account reachable in 0+ directed hops (issuer -> subject) is included.
 */
export function trustedReachableDids(
  edges: readonly GraphEdge[],
  trustedDids: readonly string[],
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.issuerDid);
    if (list) list.push(edge.subjectDid);
    else adjacency.set(edge.issuerDid, [edge.subjectDid]);
  }
  const visited = new Set<string>();
  const queue: string[] = [];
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

/**
 * Filters the network graph by badge kinds, trusted-evaluator scope, and
 * mutual-only toggle, then computes consistent per-node metrics, mutual pairs,
 * reciprocity, and leaderboards over the visible edges.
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
    const reachable = trustedReachableDids(edges, data.trustedDids);
    edges = edges.filter((edge) => reachable.has(edge.issuerDid) && reachable.has(edge.subjectDid));
  }

  // 3. Identify mutual pairs across the visible directed edges.
  const directedPairs = new Set<string>();
  for (const edge of edges) {
    directedPairs.add(`${edge.issuerDid}>${edge.subjectDid}`);
  }
  const mutualPairs = new Set<string>();
  for (const edge of edges) {
    if (directedPairs.has(`${edge.subjectDid}>${edge.issuerDid}`)) {
      mutualPairs.add(pairKey(edge.issuerDid, edge.subjectDid));
    }
  }

  // 4. Optionally restrict to mutual pairs only.
  if (options.mutualOnly) {
    edges = edges.filter((edge) => mutualPairs.has(pairKey(edge.issuerDid, edge.subjectDid)));
  }

  // 5. Collect active nodes and per-node metrics (using distinct directed pairs for reciprocity,
  //    and total visible edges for counts so rankings match every visible line).
  const metrics = new Map<string, GraphNodeMetrics>();
  const ensureMetric = (did: string) => {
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

  let endorsements = 0;
  let otherBadges = 0;
  const visibleDirectedPairs = new Set<string>();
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

    visibleDirectedPairs.add(`${edge.issuerDid}>${edge.subjectDid}`);
    visibleUndirectedPairs.add(pairKey(edge.issuerDid, edge.subjectDid));
  }

  for (const key of mutualPairs) {
    if (!visibleUndirectedPairs.has(key)) continue;
    const [a, b] = key.split("|");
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

// ---------------------------------------------------------------------------
// Deterministic lightweight 2D force simulation (zero third-party deps)
// ---------------------------------------------------------------------------

export type SimNode = {
  did: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  degree: number;
  pinned?: boolean;
};

export type SimEdge = {
  sourceIdx: number;
  targetIdx: number;
};

export function nodeRadius(degree: number): number {
  return Math.min(24, 11 + Math.sqrt(Math.max(1, degree)) * 2.5);
}

/** Deterministic golden-angle phyllotaxis seed so graphs start airy & centered. */
export function initSimulation(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  metrics: ReadonlyMap<string, GraphNodeMetrics>,
  layout: GraphLayoutMode,
): { simNodes: SimNode[]; simEdges: SimEdge[] } {
  const indexByDid = new Map<string, number>();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spacing = layout === "spread" ? 115 : layout === "radial" ? 72 : 78;

  const simNodes: SimNode[] = nodes.map((node, i) => {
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
      radius: nodeRadius(degree),
      degree,
    };
  });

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
    simEdges.push({ sourceIdx: s, targetIdx: t });
  }

  return { simNodes, simEdges };
}

/**
 * Advances one force-directed iteration with balanced Coulomb repulsion,
 * spring links, gentle layout-specific centering/rings, and direct collision
 * separation so nodes stay airy and edges remain clearly visible.
 */
export function stepSimulation(
  simNodes: SimNode[],
  simEdges: readonly SimEdge[],
  layout: GraphLayoutMode,
  alpha: number,
): void {
  const n = simNodes.length;
  if (n === 0 || alpha < 0.001) return;

  const charge = layout === "spread" ? 22_000 : layout === "radial" ? 11_000 : 9_500;
  const linkDist = layout === "spread" ? 270 : layout === "radial" ? 155 : 175;
  const linkStrength = layout === "spread" ? 0.024 : layout === "radial" ? 0.03 : 0.045;
  const gravity = layout === "spread" ? 0.0018 : layout === "radial" ? 0.003 : 0.0045;
  const minPad = layout === "spread" ? 72 : layout === "radial" ? 46 : 38;
  const maxDegree = Math.max(1, ...simNodes.map((node) => node.degree));

  // 1. Repulsion & collision separation.
  const cutoff = layout === "spread" ? 1100 : 780;
  const cutoffSq = cutoff * cutoff;
  for (let i = 0; i < n; i++) {
    const a = simNodes[i];
    for (let j = i + 1; j < n; j++) {
      const b = simNodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distSq = dx * dx + dy * dy;
      if (n > 280 && distSq > cutoffSq) continue;
      if (distSq < 1) {
        dx = ((i + j) % 2 === 0 ? 1 : -1) * 1.2;
        dy = ((i * 3 + j) % 2 === 0 ? 1 : -1) * 1.2;
        distSq = dx * dx + dy * dy;
      }
      const dist = Math.sqrt(distSq);
      const ux = dx / dist;
      const uy = dy / dist;

      const force = (charge * alpha) / (distSq + 400);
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
      if (dist < minSep) {
        const push = (minSep - dist) * 0.42;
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
    }
  }

  // 2. Link springs (scaled slightly by connected radii so hubs have extra room).
  for (const edge of simEdges) {
    const a = simNodes[edge.sourceIdx];
    const b = simNodes[edge.targetIdx];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const desired = linkDist + a.radius + b.radius;
    const diff = (dist - desired) * linkStrength * alpha;
    const fx = (dx / dist) * diff;
    const fy = (dy / dist) * diff;
    if (!a.pinned) {
      a.vx += fx;
      a.vy += fy;
    }
    if (!b.pinned) {
      b.vx -= fx;
      b.vy -= fy;
    }
  }

  // 3. Centering / radial concentric ring pull + velocity damping.
  const maxRing = Math.max(460, Math.sqrt(n) * 92);
  for (const node of simNodes) {
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    if (layout === "radial") {
      const rank = maxDegree > 1 ? 1 - Math.sqrt(node.degree / maxDegree) : 0.6;
      const targetR = rank * maxRing;
      const currentR = Math.sqrt(node.x * node.x + node.y * node.y) || 1;
      const pull = (targetR - currentR) * 0.14 * alpha;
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
  layout: GraphLayoutMode,
  ticks?: number,
): void {
  const count = ticks ?? (simNodes.length > 350 ? 75 : 130);
  let alpha = 1;
  for (let i = 0; i < count; i++) {
    stepSimulation(simNodes, simEdges, layout, alpha);
    alpha *= 0.97;
  }
}
