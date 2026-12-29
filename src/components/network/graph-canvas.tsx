"use client";

// HiDPI Canvas 2D force-directed graph renderer for /graph.
// Supports pan/zoom, node dragging, circular avatar rendering, curved mutual
// endorsement arrows, 1-hop neighborhood focus highlighting, node & edge
// hit-testing, camera focus animation, and fullscreen mode.

import { type RefObject, useCallback, useEffect, useMemo, useRef } from "react";
import { Maximize, Minimize, Minus, Plus, Scan } from "@/components/icons";
import {
  createSimulation,
  type FilteredGraph,
  type FocusLayoutOptions,
  type GraphBadgeKind,
  type GraphEdge,
  getFocusRingRadii,
  getPairKey,
  type SimEdge,
  type SimNode,
  settleSimulation,
  stepSimulation,
} from "@/lib/network/graph-model";
import { toSafeUrl } from "@/lib/safe-url";

const KIND_VAR: Record<GraphBadgeKind, string> = {
  endorsement: "--accent-indigo",
  award: "--accent-ochre",
  recognition: "--accent-pine",
  participation: "--accent-terracotta",
};

const KIND_FALLBACK: Record<GraphBadgeKind, string> = {
  endorsement: "#4f5fc2",
  award: "#b57717",
  recognition: "#0f7a5c",
  participation: "#c74b2b",
};

function readCssColor(element: HTMLElement, varName: string, fallback: string): string {
  const value = getComputedStyle(element).getPropertyValue(varName).trim();
  return value || fallback;
}

function getNodeInitials(
  displayName: string | undefined,
  handle: string | null | undefined,
  did: string,
): string {
  const name = displayName?.trim() ?? "";
  if (name && !name.startsWith("did:")) {
    const words = name.split(/[\s._-]+/).filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const cleanHandle = handle?.replace(/^@/, "").split(".")[0] ?? "";
  if (cleanHandle) return cleanHandle.slice(0, 2).toUpperCase();
  const tail =
    did
      .split(":")
      .pop()
      ?.replace(/[^a-z0-9]/gi, "") ?? "";
  return tail.length >= 2 ? tail.slice(-2).toUpperCase() : "••";
}

/** Shortest distance from point `(px, py)` to line segment `(ax, ay)-(bx, by)`. */
function getDistanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Continuous distance from point `(px, py)` to quadratic Bezier curve `(x0,y0)-(cx,cy)-(x1,y1)` with zero dead spots. */
function getDistanceToCurve(
  px: number,
  py: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
): number {
  let best = Number.POSITIVE_INFINITY;
  const steps = 16;
  let prevX = x0;
  let prevY = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const bx = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const by = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
    const d = getDistanceToSegment(px, py, prevX, prevY, bx, by);
    if (d < best) best = d;
    prevX = bx;
    prevY = by;
  }
  return best;
}

export function GraphNodeKey({ className }: { className?: string }) {
  return (
    <div className={className} aria-hidden="true">
      <span className="network-key-item">
        <span className="network-key-shape network-key-person" />
        Person
      </span>
      <span className="network-key-item">
        <span className="network-key-shape network-key-org" />
        Organization
      </span>
    </div>
  );
}

export function GraphCanvas({
  graph,
  selectedDid,
  selectedEdgeUri,
  focusRootDid,
  hopByDid,
  focusNonce,
  fullscreen,
  hideFullscreenButton = false,
  fullscreenButtonRef,
  onToggleFullscreen,
  onSelectNode,
  onFocusNode,
  onSelectEdge,
}: {
  graph: FilteredGraph;
  selectedDid: string | null;
  selectedEdgeUri: string | null;
  /** When set, centers the graph around this account with concentric degree rings. */
  focusRootDid?: string | null;
  /** Hop distance from `focusRootDid` (0 = focused account, 1 = direct, 2 = 2nd, 3 = 3rd). */
  hopByDid?: ReadonlyMap<string, number> | null;
  /** Incremented whenever the user picks a node from search/leaderboard to animate camera to it. */
  focusNonce: number;
  fullscreen: boolean;
  hideFullscreenButton?: boolean;
  fullscreenButtonRef?: RefObject<HTMLButtonElement | null>;
  onToggleFullscreen: () => void;
  onSelectNode: (did: string | null) => void;
  onFocusNode?: (did: string) => void;
  onSelectEdge: (edge: GraphEdge | null) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const simNodesRef = useRef<SimNode[]>([]);
  const simEdgesRef = useRef<SimEdge[]>([]);
  const nodeIndexRef = useRef<Map<string, number>>(new Map());
  const alphaRef = useRef(0);
  const transformRef = useRef({ x: 0, y: 0, k: 1 });
  const targetTransformRef = useRef<{ x: number; y: number; k: number } | null>(null);
  const hoveredDidRef = useRef<string | null>(null);
  const hoveredEdgeRef = useRef<string | null>(null);
  const avatarsRef = useRef<Map<string, HTMLImageElement | "loading" | "error">>(new Map());
  const mountedRef = useRef(true);
  const redrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const nodeByDid = useMemo(() => new Map(graph.nodes.map((n) => [n.did, n])), [graph.nodes]);

  // Adjacency map for instant 1-hop hover/selection highlighting.
  const neighborsByDid = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const edge of graph.edges) {
      let a = map.get(edge.issuerDid);
      if (!a) {
        a = new Set();
        map.set(edge.issuerDid, a);
      }
      a.add(edge.subjectDid);
      let b = map.get(edge.subjectDid);
      if (!b) {
        b = new Set();
        map.set(edge.subjectDid, b);
      }
      b.add(edge.issuerDid);
    }
    return map;
  }, [graph.edges]);

  // Fit graph comfortably inside the canvas viewport (using inner 94% quantile
  // on larger graphs so 1-2 distant outliers don't shrink the core cluster).
  const fitToView = useCallback((animate = false) => {
    const canvas = canvasRef.current;
    const nodes = simNodesRef.current;
    if (!canvas || nodes.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const xs = nodes.map((n) => n.x).sort((a, b) => a - b);
    const ys = nodes.map((n) => n.y).sort((a, b) => a - b);
    const trim = nodes.length > 24 ? Math.floor(nodes.length * 0.03) : 0;
    const minX = xs[trim] - 32;
    const maxX = xs[xs.length - 1 - trim] + 32;
    const minY = ys[trim] - 32;
    const maxY = ys[ys.length - 1 - trim] + 32;

    const spanX = Math.max(160, maxX - minX);
    const spanY = Math.max(160, maxY - minY);
    const pad = 40;
    const k = Math.max(
      0.24,
      Math.min(1.45, Math.min((rect.width - pad * 2) / spanX, (rect.height - pad * 2) / spanY)),
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const next = { x: rect.width / 2 - cx * k, y: rect.height / 2 - cy * k, k };
    if (animate) {
      targetTransformRef.current = next;
    } else {
      targetTransformRef.current = null;
      transformRef.current = next;
    }
    redrawRef.current();
  }, []);

  const focusLayout = useMemo<FocusLayoutOptions | undefined>(
    () => (focusRootDid && hopByDid ? { rootDid: focusRootDid, hopByDid } : undefined),
    [focusRootDid, hopByDid],
  );

  // Re-initialize deterministic simulation when graph data or focus neighborhood changes.
  useEffect(() => {
    const { simNodes, simEdges } = createSimulation(
      graph.nodes,
      graph.edges,
      graph.metrics,
      focusLayout,
    );
    settleSimulation(simNodes, simEdges, undefined, focusLayout);
    simNodesRef.current = simNodes;
    simEdgesRef.current = simEdges;
    nodeIndexRef.current = new Map(simNodes.map((n, i) => [n.did, i]));
    hoveredDidRef.current = null;
    hoveredEdgeRef.current = null;
    if (canvasRef.current) canvasRef.current.style.cursor = "grab";
    alphaRef.current = 0.16;
    fitToView(false);
  }, [graph, focusLayout, fitToView]);

  // Animate camera smoothly to selected node only when focusNonce increments
  // (e.g. chosen from search/leaderboard or initial ?select=), never on direct canvas clicks.
  const lastFocusNonceRef = useRef(0);
  useEffect(() => {
    if (focusNonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusNonce;
    if (!selectedDid || selectedDid === focusRootDid) return;
    const index = nodeIndexRef.current.get(selectedDid);
    const canvas = canvasRef.current;
    if (index === undefined || !canvas) return;
    const node = simNodesRef.current[index];
    if (!node) return;
    const rect = canvas.getBoundingClientRect();
    const k = Math.max(1.25, Math.min(2.4, transformRef.current.k));
    targetTransformRef.current = {
      x: rect.width / 2 - node.x * k,
      y: rect.height / 2 - node.y * k,
      k,
    };
    redrawRef.current();
  }, [selectedDid, focusNonce, focusRootDid]);

  // Load profile images lazily as nodes appear (no crossOrigin header because
  // we only draw onto Canvas 2D and never read back pixels, avoiding CDN CORS rejections).
  useEffect(() => {
    const cache = avatarsRef.current;
    for (const node of graph.nodes.slice(0, 500)) {
      const safeAvatar = toSafeUrl(node.avatarUrl, true);
      if (!safeAvatar || cache.has(node.did)) continue;
      cache.set(node.did, "loading");
      const image = new Image();
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.onload = () => {
        cache.set(node.did, image);
        if (mountedRef.current) redrawRef.current();
      };
      image.onerror = () => {
        cache.set(node.did, "error");
      };
      image.src = safeAvatar;
    }
  }, [graph.nodes]);

  // Keep selection props in refs so clicking a node/edge repaints cleanly
  // without tearing down observers or clearing the canvas buffer.
  const selectedDidRef = useRef(selectedDid);
  const selectedEdgeUriRef = useRef(selectedEdgeUri);
  useEffect(() => {
    selectedDidRef.current = selectedDid;
    selectedEdgeUriRef.current = selectedEdgeUri;
    redrawRef.current();
  }, [selectedDid, selectedEdgeUri]);

  // Re-fit graph smoothly when entering/exiting fullscreen or switching HUD layout modes.
  const prevLayoutRef = useRef({ fullscreen, hideFullscreenButton });
  useEffect(() => {
    const prev = prevLayoutRef.current;
    if (prev.fullscreen === fullscreen && prev.hideFullscreenButton === hideFullscreenButton)
      return;
    prevLayoutRef.current = { fullscreen, hideFullscreenButton };
    const raf = requestAnimationFrame(() => {
      fitToView(false);
    });
    return () => cancelAnimationFrame(raf);
  }, [fullscreen, hideFullscreenButton, fitToView]);

  // Main render & physics animation loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nextWidth = Math.round(rect.width * dpr);
      const nextHeight = Math.round(rect.height * dpr);
      if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
        canvas.width = nextWidth;
        canvas.height = nextHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const readTheme = () => ({
      bgColor: readCssColor(stage, "--hc-surface-panel", "#ffffff"),
      inkColor: readCssColor(stage, "--hc-text-ink", "#121211"),
      mutedColor: readCssColor(stage, "--hc-text-muted", "#686762"),
      lineColor: readCssColor(stage, "--hc-line-hairline", "#e4e2da"),
      focusColor: readCssColor(stage, "--hc-focus-ring", "#0f6e74"),
      trustedColor: readCssColor(stage, "--accent-mineral", "#0f6e74"),
      bodyFont: readCssColor(stage, "--hc-font-body", "ui-sans-serif, system-ui, sans-serif"),
      monoFont: readCssColor(stage, "--hc-font-mono", "ui-monospace, Menlo, monospace"),
      isDark: document.documentElement.getAttribute("data-hc-mode") === "dark",
      kindColors: {
        endorsement: readCssColor(stage, KIND_VAR.endorsement, KIND_FALLBACK.endorsement),
        award: readCssColor(stage, KIND_VAR.award, KIND_FALLBACK.award),
        recognition: readCssColor(stage, KIND_VAR.recognition, KIND_FALLBACK.recognition),
        participation: readCssColor(stage, KIND_VAR.participation, KIND_FALLBACK.participation),
      } satisfies Record<GraphBadgeKind, string>,
    });

    let theme = readTheme();

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const simNodes = simNodesRef.current;
      const indexByDid = nodeIndexRef.current;
      const { x: tx, y: ty, k } = transformRef.current;
      const {
        bgColor,
        inkColor,
        mutedColor,
        lineColor,
        focusColor,
        trustedColor,
        bodyFont,
        monoFont,
        isDark,
        kindColors,
      } = theme;

      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(k, k);

      // When inspecting the focus root itself without hovering another node, keep
      // the full focused neighborhood (1st/2nd/3rd degree) legible instead of dimming outer rings.
      const currentSelectedDid = selectedDidRef.current;
      const currentSelectedEdgeUri = selectedEdgeUriRef.current;
      const hoveredDid = hoveredDidRef.current;
      const activeDid =
        hoveredDid ??
        (focusRootDid && currentSelectedDid === focusRootDid ? null : currentSelectedDid);
      const activeNeighbors = activeDid ? neighborsByDid.get(activeDid) : undefined;

      // 0. Draw subtle concentric degree guide rings in focused neighborhood mode.
      if (focusLayout) {
        const rings = getFocusRingRadii(focusLayout.hopByDid);
        const maxHopPresent = Math.max(0, ...focusLayout.hopByDid.values());
        const ringLabels: Record<1 | 2 | 3, string> = {
          1: "1ST DEGREE",
          2: "2ND DEGREE",
          3: "3RD DEGREE",
        };
        for (const hop of [1, 2, 3] as const) {
          if (hop > maxHopPresent) continue;
          const r = rings[hop];
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.strokeStyle = lineColor;
          ctx.globalAlpha = hop === 1 ? 0.85 : hop === 2 ? 0.65 : 0.5;
          ctx.lineWidth = 1 / k;
          ctx.setLineDash([4 / k, 5 / k]);
          ctx.stroke();

          ctx.setLineDash([]);
          const labelFontSize = Math.max(10.5, 11 / Math.max(0.7, Math.min(1.4, k)));
          ctx.font = `500 ${labelFontSize}px ${monoFont}`;
          ctx.fillStyle = mutedColor;
          ctx.globalAlpha = 0.85;
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          // Place ring label on the upper-right diagonal (~45 deg) so it avoids 12 o'clock ring nodes.
          const labelAngle = -Math.PI / 4;
          const labelDistance = r + 6 / k;
          ctx.fillText(
            ringLabels[hop],
            Math.cos(labelAngle) * labelDistance,
            Math.sin(labelAngle) * labelDistance,
          );
          ctx.restore();
        }
      }

      // 1. Draw edges (scale density opacity smoothly so large Everyone views remain readable).
      const edgeCount = graph.edges.length;
      const densityAlpha = edgeCount <= 120 ? 0.42 : edgeCount <= 300 ? 0.24 : 0.15;
      const darkBoost = isDark ? 0.14 : 0;

      for (const edge of graph.edges) {
        const si = indexByDid.get(edge.issuerDid);
        const ti = indexByDid.get(edge.subjectDid);
        if (si === undefined || ti === undefined) continue;
        const a = simNodes[si];
        const b = simNodes[ti];

        const isMutual = graph.mutualPairs.has(getPairKey(edge.issuerDid, edge.subjectDid));
        const isSelectedEdge =
          currentSelectedEdgeUri === edge.uri || hoveredEdgeRef.current === edge.uri;
        const touchesActive =
          activeDid !== null && (edge.issuerDid === activeDid || edge.subjectDid === activeDid);
        const dimmed =
          (activeDid !== null && !touchesActive && !isSelectedEdge) ||
          (currentSelectedEdgeUri !== null && !isSelectedEdge && activeDid === null);
        const maxEdgeHop = focusLayout
          ? Math.max(
              focusLayout.hopByDid.get(edge.issuerDid) ?? 1,
              focusLayout.hopByDid.get(edge.subjectDid) ?? 1,
            )
          : 0;
        const baseEdgeAlpha = Math.min(
          0.78,
          (focusLayout ? (maxEdgeHop <= 1 ? 0.62 : maxEdgeHop === 2 ? 0.36 : 0.22) : densityAlpha) +
            darkBoost +
            (isMutual ? 0.08 : 0),
        );

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const ux = dx / distance;
        const uy = dy / distance;

        const startX = a.x + ux * (a.radius + 2);
        const startY = a.y + uy * (a.radius + 2);
        const endX = b.x - ux * (b.radius + 5);
        const endY = b.y - uy * (b.radius + 5);

        const curveOffset = isMutual ? Math.min(26, distance * 0.16) : 0;
        const midX = (startX + endX) / 2 - uy * curveOffset;
        const midY = (startY + endY) / 2 + ux * curveOffset;

        const traceEdgePath = () => {
          ctx.beginPath();
          ctx.moveTo(startX, startY);
          if (curveOffset !== 0) {
            ctx.quadraticCurveTo(midX, midY, endX, endY);
          } else {
            ctx.lineTo(endX, endY);
          }
        };

        // Soft hover/selection halo so it's immediately obvious when the cursor is over a line.
        if (isSelectedEdge) {
          ctx.save();
          ctx.strokeStyle = focusColor;
          ctx.globalAlpha = 0.22;
          ctx.lineWidth = 10 / k;
          ctx.lineCap = "round";
          traceEdgePath();
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.strokeStyle = isSelectedEdge ? focusColor : kindColors[edge.kind];
        ctx.globalAlpha = dimmed ? 0.12 : isSelectedEdge ? 1 : touchesActive ? 0.9 : baseEdgeAlpha;
        ctx.lineWidth =
          (isSelectedEdge
            ? 2.8
            : touchesActive
              ? 1.8
              : isMutual
                ? 1.4
                : focusLayout && maxEdgeHop <= 1
                  ? 1.45
                  : 1.15) / k;
        if (edge.kind === "participation") {
          ctx.setLineDash([4 / k, 4 / k]);
        }

        traceEdgePath();
        ctx.stroke();

        // Arrowhead when zoomed enough, highlighted, or in less dense graphs.
        const showArrow =
          touchesActive || isSelectedEdge || (edgeCount <= 180 ? k >= 0.45 : k >= 0.85);
        if (showArrow) {
          const angle = Math.atan2(endY - midY, endX - midX);
          const headLen = (isSelectedEdge ? 8 : 6.2) / Math.max(0.7, Math.min(1.5, k));
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.moveTo(endX, endY);
          ctx.lineTo(
            endX - headLen * Math.cos(angle - Math.PI / 6),
            endY - headLen * Math.sin(angle - Math.PI / 6),
          );
          ctx.lineTo(
            endX - headLen * Math.cos(angle + Math.PI / 6),
            endY - headLen * Math.sin(angle + Math.PI / 6),
          );
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 2. Draw all node bodies/avatars/borders first, collecting label candidates for Pass 3
      // so sibling nodes never slice through another account's name.
      interface LabelCandidate {
        sn: SimNode;
        label: string;
        priority: number;
        mustShow: boolean;
        emphasized: boolean;
        dimmed: boolean;
        isFocusRoot: boolean;
      }
      const labelCandidates: LabelCandidate[] = [];

      for (const sn of simNodes) {
        const meta = nodeByDid.get(sn.did);
        const metric = graph.metrics.get(sn.did);
        const isSelected = currentSelectedDid === sn.did;
        const isFocusRoot = focusRootDid === sn.did;
        const nodeHop = focusLayout ? (focusLayout.hopByDid.get(sn.did) ?? 1) : null;
        const isHovered = hoveredDidRef.current === sn.did;
        const isNeighbor = activeDid ? Boolean(activeNeighbors?.has(sn.did)) : false;
        const dimmed = activeDid !== null && !isSelected && !isHovered && !isNeighbor;

        ctx.save();
        ctx.globalAlpha = dimmed ? 0.24 : nodeHop === 3 ? 0.86 : 1;

        // Node shape: rounded square for organizations, circle for people.
        const traceShape = (r: number) => {
          ctx.beginPath();
          if (meta?.isOrganization && typeof ctx.roundRect === "function") {
            ctx.roundRect(sn.x - r, sn.y - r, r * 2, r * 2, Math.max(4, r * 0.32));
          } else {
            ctx.arc(sn.x, sn.y, r, 0, Math.PI * 2);
          }
        };

        // Node fill / avatar.
        traceShape(sn.radius);
        ctx.fillStyle = bgColor;
        ctx.fill();

        const avatar = avatarsRef.current.get(sn.did);
        if (
          avatar &&
          avatar !== "loading" &&
          avatar !== "error" &&
          avatar.complete &&
          avatar.naturalWidth > 0 &&
          avatar.naturalHeight > 0
        ) {
          ctx.save();
          traceShape(Math.max(1, sn.radius - 0.75));
          ctx.clip();
          const srcSide = Math.min(avatar.naturalWidth, avatar.naturalHeight);
          const sx = (avatar.naturalWidth - srcSide) / 2;
          const sy = (avatar.naturalHeight - srcSide) / 2;
          ctx.drawImage(
            avatar,
            sx,
            sy,
            srcSide,
            srcSide,
            sn.x - sn.radius,
            sn.y - sn.radius,
            sn.radius * 2,
            sn.radius * 2,
          );
          ctx.restore();
        } else {
          ctx.fillStyle = metric?.trusted ? trustedColor : kindColors.endorsement;
          ctx.globalAlpha = dimmed ? 0.12 : 0.18;
          ctx.fill();
          ctx.globalAlpha = dimmed ? 0.24 : 1;
          const initials = getNodeInitials(meta?.displayName, meta?.handle, sn.did);
          ctx.fillStyle = inkColor;
          ctx.font = `600 ${Math.max(8, sn.radius * 0.66)}px ${bodyFont}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(initials, sn.x, sn.y + 0.5);
        }

        // Outer halo ring for the focused root account so the center stands out immediately.
        if (isFocusRoot) {
          traceShape(sn.radius + 5.5 / k);
          ctx.strokeStyle = focusColor;
          ctx.globalAlpha = dimmed ? 0.25 : 0.35;
          ctx.lineWidth = 2 / k;
          ctx.stroke();
          ctx.globalAlpha = dimmed ? 0.24 : 1;
        }

        // Border ring (strong focus ring for selected/root, mineral accent for trusted evaluators).
        traceShape(sn.radius);
        ctx.strokeStyle =
          isFocusRoot || isSelected || isHovered
            ? focusColor
            : metric?.trusted
              ? trustedColor
              : lineColor;
        ctx.lineWidth =
          (isFocusRoot || isSelected || isHovered ? 3 : metric?.trusted ? 2.2 : 1.2) / k;
        ctx.stroke();

        ctx.restore();

        const showLabel =
          isFocusRoot ||
          isSelected ||
          isHovered ||
          (nodeHop === 1 && simNodes.length <= 45) ||
          (nodeHop === 1 && k >= 0.55) ||
          (isNeighbor && k >= 0.6) ||
          sn.degree >= 5 ||
          k >= 1.15;
        if (showLabel && meta) {
          const label =
            meta.displayName.length > 24 ? `${meta.displayName.slice(0, 22)}…` : meta.displayName;
          const priority =
            (isHovered ? 10_000 : 0) +
            (isSelected ? 5_000 : 0) +
            (isFocusRoot ? 2_500 : 0) +
            (nodeHop === 1 ? 400 : 0) +
            (isNeighbor ? 200 : 0) +
            sn.degree;
          labelCandidates.push({
            sn,
            label,
            priority,
            mustShow: isHovered || isSelected || isFocusRoot,
            emphasized: isFocusRoot || isSelected || isHovered,
            dimmed,
            isFocusRoot,
          });
        }
      }

      // 3. Draw labels on a dedicated top pass with screen-space collision culling
      // so text is never sliced by neighboring nodes or piled into an unreadable stack.
      labelCandidates.sort((a, b) => b.priority - a.priority);
      const placedBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const toDraw: {
        cand: LabelCandidate;
        fontSize: number;
        bx: number;
        by: number;
        bw: number;
        bh: number;
        labelY: number;
      }[] = [];

      for (const cand of labelCandidates) {
        const fontSize = Math.max(11, 11.5 / Math.max(0.7, Math.min(1.4, k)));
        ctx.font = `${cand.emphasized ? 600 : 500} ${fontSize}px ${bodyFont}`;
        const tw = ctx.measureText(cand.label).width;
        const padX = 5 / k;
        const padY = 2.5 / k;
        const labelY = cand.sn.y + cand.sn.radius + (cand.isFocusRoot ? 8 : 4.5) / k;
        const bx = cand.sn.x - tw / 2 - padX;
        const by = labelY - padY;
        const bw = tw + padX * 2;
        const bh = fontSize + padY * 2;

        // Screen-space box with a tiny breathing margin for collision checks.
        const sx0 = bx * k + tx - 2;
        const sy0 = by * k + ty - 1;
        const sx1 = (bx + bw) * k + tx + 2;
        const sy1 = (by + bh) * k + ty + 1;

        if (!cand.mustShow) {
          let overlaps = false;
          for (const box of placedBoxes) {
            if (sx0 < box.x1 && sx1 > box.x0 && sy0 < box.y1 && sy1 > box.y0) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) continue;
        }
        placedBoxes.push({ x0: sx0, y0: sy0, x1: sx1, y1: sy1 });
        toDraw.push({ cand, fontSize, bx, by, bw, bh, labelY });
      }

      // Draw lowest priority first so hovered/selected/focusRoot always paint last on top.
      for (let i = toDraw.length - 1; i >= 0; i--) {
        const { cand, fontSize, bx, by, bw, bh, labelY } = toDraw[i];
        ctx.save();
        ctx.font = `${cand.emphasized ? 600 : 500} ${fontSize}px ${bodyFont}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";

        ctx.fillStyle = bgColor;
        ctx.globalAlpha = cand.dimmed ? 0.35 : 0.92;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(bx, by, bw, bh, 4 / k);
        } else {
          ctx.rect(bx, by, bw, bh);
        }
        ctx.fill();

        ctx.fillStyle = cand.emphasized ? inkColor : mutedColor;
        ctx.globalAlpha = cand.dimmed ? 0.3 : 1;
        ctx.fillText(cand.label, cand.sn.x, labelY);
        ctx.restore();
      }

      ctx.restore();
    };

    const tick = () => {
      let keepGoing = false;

      if (alphaRef.current > 0.004) {
        stepSimulation(simNodesRef.current, simEdgesRef.current, alphaRef.current, focusLayout);
        alphaRef.current *= 0.94;
        keepGoing = true;
      }

      const target = targetTransformRef.current;
      if (target) {
        const current = transformRef.current;
        const dx = target.x - current.x;
        const dy = target.y - current.y;
        const dk = target.k - current.k;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(dk) < 0.005) {
          transformRef.current = target;
          targetTransformRef.current = null;
        } else {
          transformRef.current = {
            x: current.x + dx * 0.2,
            y: current.y + dy * 0.2,
            k: current.k + dk * 0.2,
          };
          keepGoing = true;
        }
      }

      draw();
      if (keepGoing) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const schedule = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };
    redrawRef.current = schedule;

    resize();
    schedule();

    const observer = new ResizeObserver(() => {
      resize();
      schedule();
    });
    observer.observe(canvas);

    // Repaint immediately when light/dark mode, theme, look, or webfonts change.
    const refreshTheme = () => {
      theme = readTheme();
      schedule();
    };
    const themeObserver = new MutationObserver(refreshTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-hc-mode", "data-hc-theme", "data-hc-look"],
    });
    const colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    colorSchemeQuery.addEventListener("change", refreshTheme);
    document.fonts?.addEventListener("loadingdone", refreshTheme);

    return () => {
      observer.disconnect();
      themeObserver.disconnect();
      colorSchemeQuery.removeEventListener("change", refreshTheme);
      document.fonts?.removeEventListener("loadingdone", refreshTheme);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [graph, focusRootDid, focusLayout, nodeByDid, neighborsByDid]);

  // Pointer interactions: pan, zoom, node drag, node & edge selection.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const toWorld = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const { x, y, k } = transformRef.current;
      return {
        wx: (clientX - rect.left - x) / k,
        wy: (clientY - rect.top - y) / k,
      };
    };

    const hitNode = (wx: number, wy: number): SimNode | null => {
      const nodes = simNodesRef.current;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (Math.hypot(wx - n.x, wy - n.y) <= n.radius + 4 / transformRef.current.k) {
          return n;
        }
      }
      return null;
    };

    const hitEdge = (wx: number, wy: number): GraphEdge | null => {
      const indexByDid = nodeIndexRef.current;
      const nodes = simNodesRef.current;
      const threshold = 14 / transformRef.current.k;
      let best: { edge: GraphEdge; distance: number } | null = null;
      for (const edge of graph.edges) {
        const si = indexByDid.get(edge.issuerDid);
        const ti = indexByDid.get(edge.subjectDid);
        if (si === undefined || ti === undefined) continue;
        const a = nodes[si];
        const b = nodes[ti];
        const isMutual = graph.mutualPairs.has(getPairKey(edge.issuerDid, edge.subjectDid));
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const ux = dx / distance;
        const uy = dy / distance;
        const startX = a.x + ux * (a.radius + 2);
        const startY = a.y + uy * (a.radius + 2);
        const endX = b.x - ux * (b.radius + 5);
        const endY = b.y - uy * (b.radius + 5);
        const curveOffset = isMutual ? Math.min(26, distance * 0.16) : 0;
        const midX = (startX + endX) / 2 - uy * curveOffset;
        const midY = (startY + endY) / 2 + ux * curveOffset;
        const d =
          curveOffset !== 0
            ? getDistanceToCurve(wx, wy, startX, startY, midX, midY, endX, endY)
            : getDistanceToSegment(wx, wy, startX, startY, endX, endY);
        if (d <= threshold && (!best || d < best.distance)) {
          best = { edge, distance: d };
        }
      }
      return best?.edge ?? null;
    };

    const activePointers = new Map<number, { x: number; y: number }>();
    let pinchStartDistance = 0;
    let pinchStartK = 1;
    let draggingNode: SimNode | null = null;
    let panning = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let panOrigin = { x: 0, y: 0 };

    const getPinchMetrics = () => {
      const pts = [...activePointers.values()];
      if (pts.length < 2) return null;
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      return {
        dist: Math.hypot(dx, dy) || 1,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      targetTransformRef.current = null;
      canvas.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Two-finger (or multi-touch) pinch-zoom on touch screens.
      if (activePointers.size >= 2) {
        if (draggingNode) {
          draggingNode.pinned = false;
          draggingNode = null;
        }
        panning = false;
        moved = true;
        const pinch = getPinchMetrics();
        if (pinch && pinchStartDistance === 0) {
          pinchStartDistance = pinch.dist;
          pinchStartK = transformRef.current.k;
        }
        return;
      }

      startX = e.clientX;
      startY = e.clientY;
      moved = false;

      const { wx, wy } = toWorld(e.clientX, e.clientY);
      const hit = hitNode(wx, wy);
      if (hit) {
        draggingNode = hit;
        hit.pinned = true;
      } else {
        panning = true;
        panOrigin = { x: transformRef.current.x, y: transformRef.current.y };
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (activePointers.size >= 2 && pinchStartDistance > 0) {
        const pinch = getPinchMetrics();
        if (pinch) {
          const rect = canvas.getBoundingClientRect();
          const px = pinch.midX - rect.left;
          const py = pinch.midY - rect.top;
          const current = transformRef.current;
          const nextK = Math.max(
            0.15,
            Math.min(4.5, pinchStartK * (pinch.dist / pinchStartDistance)),
          );
          const ratio = nextK / current.k;
          transformRef.current = {
            x: px - (px - current.x) * ratio,
            y: py - (py - current.y) * ratio,
            k: nextK,
          };
          redrawRef.current();
        }
        return;
      }

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 7) moved = true;

      if (draggingNode) {
        if (!moved) return;
        const { wx, wy } = toWorld(e.clientX, e.clientY);
        draggingNode.x = wx;
        draggingNode.y = wy;
        alphaRef.current = Math.max(alphaRef.current, 0.12);
        redrawRef.current();
        return;
      }

      if (panning) {
        if (!moved) return;
        transformRef.current = {
          ...transformRef.current,
          x: panOrigin.x + dx,
          y: panOrigin.y + dy,
        };
        redrawRef.current();
        return;
      }

      // Hover detection.
      const { wx, wy } = toWorld(e.clientX, e.clientY);
      const node = hitNode(wx, wy);
      const nextNode = node?.did ?? null;
      const nextEdge = node ? null : (hitEdge(wx, wy)?.uri ?? null);
      if (nextNode !== hoveredDidRef.current || nextEdge !== hoveredEdgeRef.current) {
        hoveredDidRef.current = nextNode;
        hoveredEdgeRef.current = nextEdge;
        canvas.style.cursor = nextNode || nextEdge ? "pointer" : "grab";
        redrawRef.current();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) pinchStartDistance = 0;

      if (draggingNode) {
        draggingNode.pinned = false;
        draggingNode = null;
      }
      panning = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }

      if (e.type !== "pointercancel" && !moved && activePointers.size === 0) {
        const { wx, wy } = toWorld(e.clientX, e.clientY);
        const node = hitNode(wx, wy);
        if (node) {
          onSelectEdge(null);
          onSelectNode(node.did);
        } else {
          const edge = hitEdge(wx, wy);
          if (edge) {
            onSelectNode(null);
            onSelectEdge(edge);
          } else {
            onSelectNode(null);
            onSelectEdge(null);
          }
        }
      }
    };

    const onPointerLeave = () => {
      if (draggingNode || panning) return;
      if (hoveredDidRef.current !== null || hoveredEdgeRef.current !== null) {
        hoveredDidRef.current = null;
        hoveredEdgeRef.current = null;
        canvas.style.cursor = "grab";
        redrawRef.current();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (!onFocusNode) return;
      const { wx, wy } = toWorld(e.clientX, e.clientY);
      const node = hitNode(wx, wy);
      if (node) {
        onFocusNode(node.did);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetTransformRef.current = null;
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const current = transformRef.current;
      const factor = Math.exp(-e.deltaY * 0.0014);
      const nextK = Math.max(0.15, Math.min(4.5, current.k * factor));
      const ratio = nextK / current.k;
      transformRef.current = {
        x: px - (px - current.x) * ratio,
        y: py - (py - current.y) * ratio,
        k: nextK,
      };
      redrawRef.current();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("dblclick", onDoubleClick);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("dblclick", onDoubleClick);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [graph, onSelectNode, onFocusNode, onSelectEdge]);

  const zoomBy = (factor: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const current = transformRef.current;
    const nextK = Math.max(0.15, Math.min(4.5, current.k * factor));
    const ratio = nextK / current.k;
    targetTransformRef.current = {
      x: rect.width / 2 - (rect.width / 2 - current.x) * ratio,
      y: rect.height / 2 - (rect.height / 2 - current.y) * ratio,
      k: nextK,
    };
    redrawRef.current();
  };

  return (
    <div ref={stageRef} className="network-graph-stage">
      <canvas
        ref={canvasRef}
        role="img"
        className="network-graph-canvas"
        aria-label={`Interactive endorsement and badge graph showing ${graph.nodes.length} accounts and ${graph.edges.length} connections`}
      />
      <GraphNodeKey className="network-canvas-key" />
      <div className="projects-map-controls" role="toolbar" aria-label="Graph controls">
        <div
          className={
            fullscreen && hideFullscreenButton
              ? "projects-map-control-group frosted-hud"
              : "projects-map-control-group"
          }
        >
          <button
            type="button"
            className="projects-map-control-btn"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => zoomBy(1.35)}
          >
            <Plus size={16} aria-hidden />
          </button>
          <button
            type="button"
            className="projects-map-control-btn"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => zoomBy(1 / 1.35)}
          >
            <Minus size={16} aria-hidden />
          </button>
          <button
            type="button"
            className="projects-map-control-btn"
            aria-label="Fit graph to view"
            title="Fit graph to view"
            onClick={() => fitToView(true)}
          >
            <Scan size={15} aria-hidden />
          </button>
        </div>
        {!hideFullscreenButton && (
          <div className="projects-map-control-group">
            <button
              ref={fullscreenButtonRef}
              type="button"
              className="projects-map-control-btn"
              aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              title={fullscreen ? "Exit full screen" : "Full screen"}
              onClick={onToggleFullscreen}
            >
              {fullscreen ? <Minimize size={15} aria-hidden /> : <Maximize size={15} aria-hidden />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
