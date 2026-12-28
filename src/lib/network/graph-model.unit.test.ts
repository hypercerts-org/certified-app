import { FIXED_NOW_MS } from "@test/clock";
import { describe, expect, it } from "vitest";
import {
  extractNeighborhood,
  filterNetworkGraph,
  type GraphEdge,
  type GraphNode,
  initSimulation,
  type NetworkGraphData,
  settleSimulation,
} from "./graph-model";

const node = (did: string, name: string): GraphNode => ({
  did,
  handle: `${name.toLowerCase()}.certified.one`,
  displayName: name,
  avatarUrl: null,
  isOrganization: false,
});

const edge = (
  uri: string,
  issuerDid: string,
  subjectDid: string,
  kind: GraphEdge["kind"] = "endorsement",
): GraphEdge => ({
  uri,
  badgeUri: null,
  badgeTitle: kind === "endorsement" ? "Endorsement" : "Steward Award",
  issuerDid,
  subjectDid,
  kind,
  note: null,
  dateLabel: "15 Jun 2026",
  time: FIXED_NOW_MS,
});

const FIXTURE: NetworkGraphData = {
  nodes: [
    node("did:plc:trust", "Trusted"),
    node("did:plc:alice", "Alice"),
    node("did:plc:bob", "Bob"),
    node("did:plc:isolated", "Isolated"),
    node("did:plc:outside", "Outside"),
    node("did:plc:untrusted", "Untrusted"),
  ],
  edges: [
    edge("at://1", "did:plc:trust", "did:plc:alice", "endorsement"),
    edge("at://2", "did:plc:alice", "did:plc:trust", "endorsement"),
    edge("at://3", "did:plc:alice", "did:plc:bob", "award"),
    // Incoming-only edge into a trusted evaluator must NOT make the sender trusted-reachable.
    edge("at://5", "did:plc:untrusted", "did:plc:trust", "endorsement"),
    // Disconnected component unreachable from Trusted evaluator
    edge("at://4", "did:plc:isolated", "did:plc:outside", "endorsement"),
  ],
  trustedDids: ["did:plc:trust"],
  loadedKinds: ["endorsement", "award", "recognition"],
  truncatedKinds: [],
};

describe("filterNetworkGraph", () => {
  it("restricts trusted scope via outward directed BFS from trusted evaluators and counts visible non-endorsement badges in rankings", () => {
    const res = filterNetworkGraph(FIXTURE, {
      scope: "trusted",
      kinds: new Set(["endorsement", "award"]),
    });

    expect(res.nodes.map((n) => n.did).sort()).toEqual([
      "did:plc:alice",
      "did:plc:bob",
      "did:plc:trust",
    ]);
    expect(res.stats).toEqual({
      endorsements: 2,
      otherBadges: 1,
      accounts: 3,
      mutualPairs: 1,
      reciprocityPct: 50,
    });
    // Alice gave 1 endorsement + 1 award = 2 visible outgoing connections.
    expect(res.topIssuers[0]).toMatchObject({
      node: { did: "did:plc:alice" },
      count: 2,
    });
  });

  it("includes disconnected and incoming-only accounts in Everyone scope and computes mutual pair reciprocity", () => {
    const everyone = filterNetworkGraph(FIXTURE, {
      scope: "everyone",
      kinds: new Set(["endorsement"]),
    });
    expect(everyone.nodes).toHaveLength(5);
    expect(everyone.stats.mutualPairs).toBe(1);
    expect(everyone.stats.reciprocityPct).toBe(33);
  });

  it("caps reciprocity per unique pair even with parallel edges and ignores self-loops in mutual pairs", () => {
    const parallel: NetworkGraphData = {
      nodes: [node("did:plc:a", "A"), node("did:plc:b", "B")],
      edges: [
        edge("at://p1", "did:plc:a", "did:plc:b", "endorsement"),
        edge("at://p2", "did:plc:a", "did:plc:b", "award"),
        edge("at://p3", "did:plc:b", "did:plc:a", "endorsement"),
        edge("at://self", "did:plc:a", "did:plc:a", "endorsement"),
      ],
      trustedDids: [],
      loadedKinds: ["endorsement", "award"],
      truncatedKinds: [],
    };
    const res = filterNetworkGraph(parallel, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });
    expect(res.stats.mutualPairs).toBe(1);
    expect(res.stats.reciprocityPct).toBe(100);
  });

  it("filters trusted scope to only networks reachable from selected activeTrustedDids, returning empty when none are checked", () => {
    const multiTrusted: NetworkGraphData = {
      ...FIXTURE,
      trustedDids: ["did:plc:trust", "did:plc:isolated"],
    };

    // Only selecting `did:plc:isolated` excludes `did:plc:trust`'s component entirely.
    const subset = filterNetworkGraph(multiTrusted, {
      scope: "trusted",
      kinds: new Set(["endorsement", "award"]),
      activeTrustedDids: new Set(["did:plc:isolated"]),
    });
    expect(subset.nodes.map((n) => n.did).sort()).toEqual(["did:plc:isolated", "did:plc:outside"]);
    expect(subset.metrics.get("did:plc:isolated")?.trusted).toBe(true);

    // Unchecking all evaluators must return an empty graph rather than silently falling back to all.
    const none = filterNetworkGraph(multiTrusted, {
      scope: "trusted",
      kinds: new Set(["endorsement", "award"]),
      activeTrustedDids: new Set(),
    });
    expect(none.nodes).toHaveLength(0);
    expect(none.edges).toHaveLength(0);
  });

  it("settles non-overlapping finite coordinates across the network", () => {
    const res = filterNetworkGraph(FIXTURE, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });

    const { simNodes, simEdges } = initSimulation(res.nodes, res.edges, res.metrics);
    settleSimulation(simNodes, simEdges);
    expect(simNodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    // No two settled nodes should overlap.
    for (let i = 0; i < simNodes.length; i++) {
      for (let j = i + 1; j < simNodes.length; j++) {
        const dist = Math.hypot(simNodes[i].x - simNodes[j].x, simNodes[i].y - simNodes[j].y);
        expect(dist).toBeGreaterThan(simNodes[i].radius + simNodes[j].radius);
      }
    }
  });

  it("keeps hub-and-leaf graphs separated without piling up when n > 280 (spatial grid)", () => {
    // 2 hubs + 280 leaves = 282 nodes, crossing the n > 280 spatial-grid threshold.
    const hubs = [node("did:plc:hub0", "Hub0"), node("did:plc:hub1", "Hub1")];
    const leaves: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    for (let h = 0; h < 2; h++) {
      for (let i = 0; i < 140; i++) {
        const did = `did:plc:h${h}leaf${i}`;
        leaves.push(node(did, `H${h}L${i}`));
        edges.push(edge(`at://${h}/${i}`, hubs[h].did, did, "endorsement"));
      }
    }
    const large: NetworkGraphData = {
      nodes: [...hubs, ...leaves],
      edges,
      trustedDids: [hubs[0].did, hubs[1].did],
      loadedKinds: ["endorsement"],
      truncatedKinds: [],
    };
    const filtered = filterNetworkGraph(large, {
      scope: "everyone",
      kinds: new Set(["endorsement"]),
    });
    const { simNodes, simEdges } = initSimulation(filtered.nodes, filtered.edges, filtered.metrics);
    settleSimulation(simNodes, simEdges, 25);

    expect(simNodes).toHaveLength(282);
    expect(simNodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);

    let overlaps = 0;
    for (let i = 0; i < simNodes.length; i++) {
      for (let j = i + 1; j < simNodes.length; j++) {
        const dx = simNodes[i].x - simNodes[j].x;
        const dy = simNodes[i].y - simNodes[j].y;
        const sumR = simNodes[i].radius + simNodes[j].radius;
        if (dx * dx + dy * dy < sumR * sumR) overlaps++;
      }
    }
    expect(overlaps).toBeLessThan(20);
  });
});

describe("extractNeighborhood", () => {
  const CHAIN: NetworkGraphData = {
    nodes: [
      node("did:plc:root", "Root"),
      node("did:plc:in1", "IncomingFirst"),
      node("did:plc:out1", "OutgoingFirst"),
      node("did:plc:deg2", "SecondDegree"),
      node("did:plc:deg3", "ThirdDegree"),
      node("did:plc:deg4", "FourthDegree"),
    ],
    edges: [
      // Both incoming and outgoing count as 1st-degree direct connections.
      edge("at://c1", "did:plc:in1", "did:plc:root", "endorsement"),
      edge("at://c2", "did:plc:root", "did:plc:out1", "endorsement"),
      // Interconnection between two 1st-degree peers should stay visible at depth 1.
      edge("at://c3", "did:plc:in1", "did:plc:out1", "award"),
      // 2nd, 3rd, and 4th degree chain.
      edge("at://c4", "did:plc:out1", "did:plc:deg2", "endorsement"),
      edge("at://c5", "did:plc:deg3", "did:plc:deg2", "endorsement"),
      edge("at://c6", "did:plc:deg3", "did:plc:deg4", "endorsement"),
    ],
    trustedDids: [],
    loadedKinds: ["endorsement", "award", "recognition"],
    truncatedKinds: [],
  };

  it("extracts undirected 1st, 2nd, and 3rd degree neighborhoods with accurate per-degree counts", () => {
    const base = filterNetworkGraph(CHAIN, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });

    const d1 = extractNeighborhood(base, "did:plc:root", 1);
    expect(d1).not.toBeNull();
    expect(d1?.countsByDegree).toEqual({ 1: 2, 2: 1, 3: 1 });
    expect(d1?.graph.nodes.map((n) => n.did).sort()).toEqual([
      "did:plc:in1",
      "did:plc:out1",
      "did:plc:root",
    ]);
    // Includes both direct edges and the peer-to-peer edge between 1st-degree connections.
    expect(d1?.graph.edges).toHaveLength(3);

    const d2 = extractNeighborhood(base, "did:plc:root", 2);
    expect(d2?.graph.nodes.map((n) => n.did).sort()).toEqual([
      "did:plc:deg2",
      "did:plc:in1",
      "did:plc:out1",
      "did:plc:root",
    ]);

    const d3 = extractNeighborhood(base, "did:plc:root", 3);
    expect(d3?.graph.nodes.map((n) => n.did).sort()).toEqual([
      "did:plc:deg2",
      "did:plc:deg3",
      "did:plc:in1",
      "did:plc:out1",
      "did:plc:root",
    ]);
    // 4th-degree node must stay outside 3rd-degree neighborhood.
    expect(d3?.hopByDid.has("did:plc:deg4")).toBe(false);
  });

  it("follows outgoing (given) and incoming (received) endorsement chains independently", () => {
    const base = filterNetworkGraph(CHAIN, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });

    // Outgoing from root: root -> out1 (1st) -> deg2 (2nd). Never follows in1 -> root or deg3 -> deg2.
    const out = extractNeighborhood(base, "did:plc:root", 2, "outgoing");
    expect(out?.countsByDegree).toEqual({ 1: 1, 2: 1, 3: 0 });
    expect(out?.graph.nodes.map((n) => n.did).sort()).toEqual([
      "did:plc:deg2",
      "did:plc:out1",
      "did:plc:root",
    ]);

    // Incoming into root: in1 -> root (1st). Nothing endorses in1, so 2nd & 3rd are 0.
    const inc = extractNeighborhood(base, "did:plc:root", 2, "incoming");
    expect(inc?.countsByDegree).toEqual({ 1: 1, 2: 0, 3: 0 });
    expect(inc?.graph.nodes.map((n) => n.did).sort()).toEqual(["did:plc:in1", "did:plc:root"]);
    expect(inc?.graph.edges.map((e) => e.uri)).toEqual(["at://c1"]);
  });

  it("drops back-edges in directed mode and supports fallbackNode or null when root is absent", () => {
    const cyclic: NetworkGraphData = {
      ...CHAIN,
      edges: [
        ...CHAIN.edges,
        // Back-edge from out1 -> root should NOT appear in outgoing-only view.
        edge("at://back", "did:plc:out1", "did:plc:root", "endorsement"),
      ],
    };
    const base = filterNetworkGraph(cyclic, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });
    const out = extractNeighborhood(base, "did:plc:root", 2, "outgoing");
    expect(out?.graph.edges.map((e) => e.uri)).not.toContain("at://back");
    expect(out?.graph.edges.map((e) => e.uri).sort()).toEqual(["at://c2", "at://c4"]);

    // Missing root returns null without fallbackNode, and a single-node graph with fallbackNode.
    expect(extractNeighborhood(base, "did:plc:ghost", 1)).toBeNull();
    const fallback = node("did:plc:ghost", "Ghost");
    const withFallback = extractNeighborhood(base, "did:plc:ghost", 1, "both", [], fallback);
    expect(withFallback?.graph.nodes.map((n) => n.did)).toEqual(["did:plc:ghost"]);
    expect(withFallback?.countsByDegree).toEqual({ 1: 0, 2: 0, 3: 0 });
  });

  it("anchors the focused account at the origin and separates degrees into concentric rings", () => {
    const base = filterNetworkGraph(CHAIN, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
    });
    const d3 = extractNeighborhood(base, "did:plc:root", 3);
    expect(d3).not.toBeNull();
    if (!d3) return;

    const focus = { rootDid: d3.rootDid, hopByDid: d3.hopByDid };
    const { simNodes, simEdges } = initSimulation(
      d3.graph.nodes,
      d3.graph.edges,
      d3.graph.metrics,
      focus,
    );
    settleSimulation(simNodes, simEdges, undefined, focus);

    const byDid = new Map(simNodes.map((n) => [n.did, n]));
    const root = byDid.get("did:plc:root");
    const deg1 = byDid.get("did:plc:out1");
    const deg2 = byDid.get("did:plc:deg2");
    const deg3 = byDid.get("did:plc:deg3");
    expect(root).toMatchObject({ x: 0, y: 0 });
    expect(deg1).toBeDefined();
    expect(deg2).toBeDefined();
    expect(deg3).toBeDefined();
    if (!deg1 || !deg2 || !deg3) return;
    expect(Math.hypot(deg2.x, deg2.y)).toBeGreaterThan(Math.hypot(deg1.x, deg1.y));
    expect(Math.hypot(deg3.x, deg3.y)).toBeGreaterThan(Math.hypot(deg2.x, deg2.y));
  });
});
