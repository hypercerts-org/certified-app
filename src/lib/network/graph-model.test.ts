import { describe, expect, it } from "vitest";
import {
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
  date: "6 Dec 2026",
  time: 1_700_000_000_000,
});

const FIXTURE: NetworkGraphData = {
  nodes: [
    node("did:plc:trust", "Trusted"),
    node("did:plc:alice", "Alice"),
    node("did:plc:bob", "Bob"),
    node("did:plc:isolated", "Isolated"),
    node("did:plc:outside", "Outside"),
  ],
  edges: [
    edge("at://1", "did:plc:trust", "did:plc:alice", "endorsement"),
    edge("at://2", "did:plc:alice", "did:plc:trust", "endorsement"),
    edge("at://3", "did:plc:alice", "did:plc:bob", "award"),
    // Disconnected component unreachable from Trusted evaluator
    edge("at://4", "did:plc:isolated", "did:plc:outside", "endorsement"),
  ],
  trustedDids: ["did:plc:trust"],
  truncatedKinds: [],
};

describe("filterNetworkGraph", () => {
  it("restricts trusted scope via outward directed BFS from trusted evaluators and counts visible non-endorsement badges in rankings", () => {
    const res = filterNetworkGraph(FIXTURE, {
      scope: "trusted",
      kinds: new Set(["endorsement", "award"]),
      mutualOnly: false,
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

  it("includes disconnected components in Everyone scope and filters cleanly to mutual pairs", () => {
    const everyone = filterNetworkGraph(FIXTURE, {
      scope: "everyone",
      kinds: new Set(["endorsement"]),
      mutualOnly: false,
    });
    expect(everyone.nodes).toHaveLength(4);
    expect(everyone.stats.mutualPairs).toBe(1);

    const mutual = filterNetworkGraph(FIXTURE, {
      scope: "everyone",
      kinds: new Set(["endorsement"]),
      mutualOnly: true,
    });
    expect(mutual.nodes.map((n) => n.did).sort()).toEqual(["did:plc:alice", "did:plc:trust"]);
    expect(mutual.stats.reciprocityPct).toBe(100);
  });

  it("settles deterministic finite coordinates across all layout modes", () => {
    const res = filterNetworkGraph(FIXTURE, {
      scope: "everyone",
      kinds: new Set(["endorsement", "award"]),
      mutualOnly: false,
    });
    for (const mode of ["network", "radial", "spread"] as const) {
      const { simNodes, simEdges } = initSimulation(res.nodes, res.edges, res.metrics, mode);
      settleSimulation(simNodes, simEdges, mode, 40);
      expect(simNodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    }
  });
});
