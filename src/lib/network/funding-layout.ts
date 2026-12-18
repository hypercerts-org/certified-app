// Pure visual layout math for /funding:
// - Squarified treemap with tail folding (caps tiles so long tails stay readable)
// - 3-column Sankey flow (Gift size -> Confirmed by -> Destination) with currency-aware tiers

import { formatCurrency, KNOWN_ISO_CURRENCIES } from "@/lib/format";
import type {
  DecodedFundingDataset,
  DecodedReceipt,
  FundingConfirmRole,
  ProjectFundingAggregate,
} from "./funding-types";

const MAX_TREEMAP_TILES = 24;
const MAX_FLOW_DESTINATIONS = 8;
const MAX_FLOW_RECORDERS = 6;
const MIN_TREEMAP_SIDE = 0.5;

export type TreemapRect<T> = {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Selects the top MAX_TREEMAP_TILES projects so the mosaic stays crisp and readable. */
export function buildTreemapProjects(
  projects: readonly ProjectFundingAggregate[],
): ProjectFundingAggregate[] {
  return projects.slice(0, MAX_TREEMAP_TILES);
}

function worstAspect(areas: readonly number[], side: number): number {
  if (areas.length === 0 || side <= 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const a of areas) {
    sum += a;
    if (a < min) min = a;
    if (a > max) max = a;
  }
  if (min <= 0 || sum <= 0) return Number.POSITIVE_INFINITY;
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/** Squarified treemap (Bruls-Huizing-van Wijk) over normalized [0..width] × [0..height]. */
export function squarifyTreemap<T>(
  items: readonly { item: T; value: number }[],
  width = 100,
  height = 100,
): TreemapRect<T>[] {
  const positive = items.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  if (positive.length === 0 || width <= 0 || height <= 0) return [];

  const totalValue = positive.reduce((s, d) => s + d.value, 0);
  const totalArea = width * height;
  const scaled = positive.map((d) => ({
    item: d.item,
    area: (d.value / totalValue) * totalArea,
  }));

  const out: TreemapRect<T>[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let idx = 0;

  while (idx < scaled.length && w > MIN_TREEMAP_SIDE && h > MIN_TREEMAP_SIDE) {
    const shortSide = Math.min(w, h);
    const row: typeof scaled = [];
    const rowAreas: number[] = [];

    while (idx < scaled.length) {
      const next = scaled[idx];
      if (!next) break;
      const candAreas = [...rowAreas, next.area];
      if (
        row.length === 0 ||
        worstAspect(candAreas, shortSide) <= worstAspect(rowAreas, shortSide)
      ) {
        row.push(next);
        rowAreas.push(next.area);
        idx += 1;
      } else {
        break;
      }
    }

    const rowSum = rowAreas.reduce((s, a) => s + a, 0);
    if (rowSum <= 0) break;

    if (w >= h) {
      const stripW = rowSum / h;
      let cy = y;
      for (const entry of row) {
        const eh = entry.area / stripW;
        out.push({ item: entry.item, x, y: cy, w: stripW, h: eh });
        cy += eh;
      }
      x += stripW;
      w -= stripW;
    } else {
      const stripH = rowSum / w;
      let cx = x;
      for (const entry of row) {
        const ew = entry.area / stripH;
        out.push({ item: entry.item, x: cx, y, w: ew, h: stripH });
        cx += ew;
      }
      y += stripH;
      h -= stripH;
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 3-Column Sankey Flow (Gift size -> Confirmed by -> Destination)
// ---------------------------------------------------------------------------

export type FlowNode = {
  id: string;
  label: string;
  total: number;
  count: number;
  share: number;
  col: 0 | 1 | 2;
  tone: "size" | "verified" | "muted" | "destination";
  filterProjectUri?: string;
};

export type FlowLink = {
  source: string;
  target: string;
  total: number;
  count: number;
};

const STABLECOIN_LIKE = new Set([
  "USDC",
  "USDC.E",
  "USDBC",
  "USDT",
  "DAI",
  "SDAI",
  "FRAX",
  "LUSD",
  "GHO",
  "TUSD",
  "USDM",
  "EURC",
  "EURE",
  "EURA",
  "USDS",
  "USDE",
  "PYUSD",
  "XDAI",
  "CUSD",
  "CEUR",
  "GLO",
  "USDGLO",
]);

function giftTierThresholds(currency: string, maxVal: number): readonly number[] {
  const upper = currency.toUpperCase();
  if (KNOWN_ISO_CURRENCIES.has(upper) || STABLECOIN_LIKE.has(upper)) {
    return [25, 100, 500, 2_500];
  }
  if (maxVal <= 1) return [0.01, 0.1, 0.25, 0.5];
  if (maxVal <= 50) return [0.1, 1, 5, 25];
  return [25, 100, 500, 2_500];
}

function giftTierOf(
  value: number,
  thresholds: readonly number[],
  currency: string,
): { index: number; label: string } {
  const fmt = (n: number) =>
    formatCurrency(n, currency, { whole: Number.isInteger(n), wholeAboveThousand: true });
  for (let i = 0; i < thresholds.length; i++) {
    const hi = thresholds[i] ?? 0;
    if (value < hi) {
      if (i === 0) return { index: 0, label: `Under ${fmt(hi)}` };
      const lo = thresholds[i - 1] ?? 0;
      return { index: i, label: `${fmt(lo)} – ${fmt(hi)}` };
    }
  }
  const top = thresholds[thresholds.length - 1] ?? 0;
  return { index: thresholds.length, label: `${fmt(top)}+` };
}

function recorderTone(role: FundingConfirmRole): "verified" | "muted" {
  return role === "platform" || role === "both" ? "verified" : "muted";
}

function recorderBucket(
  r: DecodedReceipt,
  decoded: DecodedFundingDataset,
): { key: string; label: string; tone: "verified" | "muted" } {
  if (r.provenance === "platform") {
    const label = decoded.platformLabelByDid.get(r.recorderDid) ?? r.recorderDid;
    return { key: r.recorderDid, label, tone: "verified" };
  }
  if (r.provenance === "both") return { key: "__both__", label: "Both sides", tone: "verified" };
  if (r.provenance === "sender") return { key: "__sender__", label: "Funder only", tone: "muted" };
  if (r.provenance === "recipient") {
    return { key: "__recipient__", label: "Recipient only", tone: "muted" };
  }
  return { key: "__other__", label: "Other publishers", tone: "muted" };
}

export function computeFundingFlow(
  receipts: readonly DecodedReceipt[],
  decoded: DecodedFundingDataset,
  currency: string,
): { nodes: FlowNode[]; links: FlowLink[]; total: number } {
  if (receipts.length === 0) return { nodes: [], links: [], total: 0 };

  let maxVal = 0;
  const projTotals = new Map<string, number>();
  const recTotals = new Map<string, number>();
  for (const r of receipts) {
    if (r.value > maxVal) maxVal = r.value;
    const pKey = r.projectUri ?? "__direct__";
    projTotals.set(pKey, (projTotals.get(pKey) ?? 0) + r.value);
    const rec = recorderBucket(r, decoded);
    recTotals.set(rec.key, (recTotals.get(rec.key) ?? 0) + r.value);
  }

  const thresholds = giftTierThresholds(currency, maxVal);
  const topProjectKeys = new Set(
    [...projTotals.entries()]
      .filter(([k]) => k !== "__direct__")
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_FLOW_DESTINATIONS)
      .map(([k]) => k),
  );
  const topRecKeys = new Set(
    [...recTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_FLOW_RECORDERS)
      .map(([k]) => k),
  );

  const nodeMap = new Map<string, FlowNode & { order: number }>();
  const linkMap = new Map<string, FlowLink>();
  let total = 0;

  const addNode = (
    id: string,
    label: string,
    col: 0 | 1 | 2,
    tone: FlowNode["tone"],
    val: number,
    order: number,
    filterProjectUri?: string,
  ) => {
    const existing = nodeMap.get(id);
    if (existing) {
      existing.total += val;
      existing.count += 1;
    } else {
      nodeMap.set(id, {
        id,
        label,
        total: val,
        count: 1,
        share: 0,
        col,
        tone,
        order,
        filterProjectUri,
      });
    }
  };

  const addLink = (source: string, target: string, val: number) => {
    const key = `${source}->${target}`;
    const existing = linkMap.get(key);
    if (existing) {
      existing.total += val;
      existing.count += 1;
    } else {
      linkMap.set(key, { source, target, total: val, count: 1 });
    }
  };

  for (const r of receipts) {
    total += r.value;
    const tier = giftTierOf(r.value, thresholds, currency);
    const sizeId = `size:${tier.index}`;
    addNode(sizeId, tier.label, 0, "size", r.value, tier.index);

    const rec = recorderBucket(r, decoded);
    const recKey = topRecKeys.has(rec.key) ? rec.key : "__other_rec__";
    const recLabel = recKey === "__other_rec__" ? "Other recorders" : rec.label;
    const recTone = recKey === "__other_rec__" ? "muted" : recorderTone(r.provenance);
    const recId = `rec:${recKey}`;
    addNode(recId, recLabel, 1, recTone, r.value, 0);

    const projKey =
      r.projectUri && topProjectKeys.has(r.projectUri)
        ? r.projectUri
        : r.projectUri
          ? "__other_proj__"
          : "__direct__";
    const projLabel =
      projKey === "__other_proj__"
        ? "Other projects"
        : projKey === "__direct__"
          ? "Direct to account"
          : (decoded.projectByUri.get(projKey)?.title ?? "Untitled project");
    const projId = `proj:${projKey}`;
    addNode(
      projId,
      projLabel,
      2,
      "destination",
      r.value,
      0,
      r.projectUri && topProjectKeys.has(r.projectUri) ? r.projectUri : undefined,
    );

    addLink(sizeId, recId, r.value);
    addLink(recId, projId, r.value);
  }

  const nodes: FlowNode[] = [...nodeMap.values()]
    .sort((a, b) => {
      if (a.col !== b.col) return a.col - b.col;
      if (a.col === 0) return a.order - b.order;
      return b.total - a.total;
    })
    .map(({ order: _order, ...node }) => ({
      ...node,
      share: total > 0 ? node.total / total : 0,
    }));

  return { nodes, links: [...linkMap.values()], total };
}
