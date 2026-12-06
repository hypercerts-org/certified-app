// Pure funding dataset filtering, multi-currency totals, squarified treemap,
// 3-column Sankey flow, timeline binning, and leaderboards for /funding.

export type FundingProvenance = "platform" | "funder" | "recipient";
export type FundingViewTab = "projects" | "funders" | "flow" | "timeline" | "receipts";
export type FundingTimeRange = "all" | "90d" | "30d";

export type FundingActorSummary = {
  did: string;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  isOrganization: boolean;
};

export type FundingProjectSummary = {
  uri: string;
  title: string;
  href: string;
  imageUrl: string | null;
};

export type CompactFundingReceipt = {
  uri: string;
  recorderDid: string;
  provenance: FundingProvenance;
  fromKind: "account" | "text" | "anonymous";
  fromKey: string | null;
  toKind: "account" | "text" | "anonymous";
  toKey: string | null;
  forUri: string | null;
  value: number | null;
  currency: string | null;
  amount: string | null;
  date: string | null;
  stamp: string | null;
  time: number;
  type: string | null;
  network: string | null;
  txShort: string | null;
  txHref: string | null;
  notes: string | null;
};

export type NetworkFundingData = {
  receipts: CompactFundingReceipt[];
  actors: Record<string, FundingActorSummary>;
  projects: Record<string, FundingProjectSummary>;
  /** Top third-party platform recorders by receipt count (for provenance chips). */
  topPlatforms: { did: string; count: number }[];
  currencies: { currency: string; total: number; count: number }[];
  truncated: boolean;
};

export type FundingFilterState = {
  /** Included provenance roles: "platform", "funder", "recipient". */
  roles: ReadonlySet<FundingProvenance>;
  /** When non-empty and "platform" is enabled, restricts platform receipts to these recorder DIDs (plus "other" for unlisted platforms). */
  platforms: ReadonlySet<string>;
  currency: string;
  range: FundingTimeRange;
  projectUri: string | null;
  actorDid: string | null;
  query: string;
};

export function classifyReceiptProvenance(
  recorderDid: string,
  fromDid: string | null,
  toDid: string | null,
): FundingProvenance {
  if (fromDid && recorderDid === fromDid) return "funder";
  if (toDid && recorderDid === toDid) return "recipient";
  return "platform";
}

export function giftSizeBucket(value: number): string {
  if (value < 25) return "Under $25";
  if (value < 100) return "$25 – $99";
  if (value < 500) return "$100 – $499";
  if (value < 2500) return "$500 – $2,499";
  return "$2,500+";
}

export const GIFT_SIZE_ORDER = [
  "Under $25",
  "$25 – $99",
  "$100 – $499",
  "$500 – $2,499",
  "$2,500+",
] as const;

export function filterFundingReceipts(
  data: NetworkFundingData,
  filter: FundingFilterState,
  nowMs = Date.now(),
): {
  /** All matching receipts across currencies (for multi-currency awareness). */
  allCurrencies: CompactFundingReceipt[];
  /** Matching receipts in the active currency (for charts & totals). */
  inCurrency: CompactFundingReceipt[];
  otherCurrencies: { currency: string; total: number; count: number }[];
} {
  const topPlatformDids = new Set(data.topPlatforms.map((p) => p.did));
  const cutoff =
    filter.range === "30d"
      ? nowMs - 30 * 86_400_000
      : filter.range === "90d"
        ? nowMs - 90 * 86_400_000
        : 0;
  const q = filter.query.trim().toLowerCase();

  const allCurrencies: CompactFundingReceipt[] = [];
  for (const r of data.receipts) {
    if (cutoff > 0 && r.time < cutoff) continue;

    if (r.provenance === "platform") {
      if (!filter.roles.has("platform")) continue;
      if (filter.platforms.size > 0) {
        const key = topPlatformDids.has(r.recorderDid) ? r.recorderDid : "other";
        if (!filter.platforms.has(key)) continue;
      }
    } else if (!filter.roles.has(r.provenance)) {
      continue;
    }

    if (filter.projectUri && r.forUri !== filter.projectUri) continue;
    if (filter.actorDid && r.fromKey !== filter.actorDid && r.toKey !== filter.actorDid) continue;

    if (q) {
      const proj = r.forUri ? data.projects[r.forUri] : undefined;
      const fromActor = r.fromKind === "account" && r.fromKey ? data.actors[r.fromKey] : undefined;
      const toActor = r.toKind === "account" && r.toKey ? data.actors[r.toKey] : undefined;
      const recActor = data.actors[r.recorderDid];
      const haystack = [
        proj?.title,
        fromActor?.displayName,
        fromActor?.handle,
        r.fromKind === "text" ? r.fromKey : null,
        toActor?.displayName,
        toActor?.handle,
        r.toKind === "text" ? r.toKey : null,
        recActor?.displayName,
        recActor?.handle,
        r.notes,
        r.amount,
        r.txShort,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) continue;
    }

    allCurrencies.push(r);
  }

  const inCurrency: CompactFundingReceipt[] = [];
  const otherMap = new Map<string, { total: number; count: number }>();

  for (const r of allCurrencies) {
    const cur = (r.currency ?? "USD").toUpperCase();
    if (filter.currency === "ALL" || cur === filter.currency) {
      inCurrency.push(r);
    } else if (r.value !== null) {
      const bucket = otherMap.get(cur) ?? { total: 0, count: 0 };
      bucket.total += r.value;
      bucket.count += 1;
      otherMap.set(cur, bucket);
    }
  }

  const otherCurrencies = [...otherMap.entries()]
    .map(([currency, stats]) => ({ currency, ...stats }))
    .sort((a, b) => b.count - a.count || b.total - a.total);

  return { allCurrencies, inCurrency, otherCurrencies };
}

export type ProjectFundingAggregate = {
  uri: string;
  title: string;
  href: string;
  imageUrl: string | null;
  total: number;
  gifts: number;
  namedDonors: number;
  anonymousGifts: number;
  /** Daily totals in chronological order for a mini sparkline. */
  sparkline: number[];
};

export function aggregateByProject(
  receipts: readonly CompactFundingReceipt[],
  projects: Record<string, FundingProjectSummary>,
): ProjectFundingAggregate[] {
  const byUri = new Map<
    string,
    {
      total: number;
      gifts: number;
      donors: Set<string>;
      anonymousGifts: number;
      byDay: Map<string, number>;
    }
  >();

  for (const r of receipts) {
    if (!r.forUri || r.value === null) continue;
    let agg = byUri.get(r.forUri);
    if (!agg) {
      agg = { total: 0, gifts: 0, donors: new Set(), anonymousGifts: 0, byDay: new Map() };
      byUri.set(r.forUri, agg);
    }
    agg.total += r.value;
    agg.gifts += 1;
    if (r.fromKind === "anonymous") agg.anonymousGifts += 1;
    else if (r.fromKey) agg.donors.add(r.fromKey);
    if (r.time > 0) {
      const day = new Date(r.time).toISOString().slice(0, 10);
      agg.byDay.set(day, (agg.byDay.get(day) ?? 0) + r.value);
    }
  }

  return [...byUri.entries()]
    .map(([uri, agg]) => {
      const meta = projects[uri];
      const sortedDays = [...agg.byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      return {
        uri,
        title: meta?.title ?? "Untitled project",
        href: meta?.href ?? "#",
        imageUrl: meta?.imageUrl ?? null,
        total: agg.total,
        gifts: agg.gifts,
        namedDonors: agg.donors.size,
        anonymousGifts: agg.anonymousGifts,
        sparkline: sortedDays.map(([, v]) => v),
      };
    })
    .sort((a, b) => b.total - a.total || b.gifts - a.gifts);
}

export type AccountFundingRank = {
  key: string;
  isAccount: boolean;
  label: string;
  handle: string | null;
  avatarUrl: string | null;
  total: number;
  gifts: number;
  projectCount: number;
};

export function aggregateAccounts(
  receipts: readonly CompactFundingReceipt[],
  actors: Record<string, FundingActorSummary>,
  side: "from" | "to",
): AccountFundingRank[] {
  const byKey = new Map<
    string,
    { isAccount: boolean; total: number; gifts: number; projects: Set<string> }
  >();

  for (const r of receipts) {
    if (r.value === null) continue;
    const kind = side === "from" ? r.fromKind : r.toKind;
    const key = side === "from" ? r.fromKey : r.toKey;
    if (kind === "anonymous" || !key) continue;
    let agg = byKey.get(key);
    if (!agg) {
      agg = { isAccount: kind === "account", total: 0, gifts: 0, projects: new Set() };
      byKey.set(key, agg);
    }
    agg.total += r.value;
    agg.gifts += 1;
    if (r.forUri) agg.projects.add(r.forUri);
  }

  return [...byKey.entries()]
    .map(([key, agg]) => {
      const actor = agg.isAccount ? actors[key] : undefined;
      const shortened = key.length > 18 && !actor ? `${key.slice(0, 8)}…${key.slice(-6)}` : key;
      return {
        key,
        isAccount: agg.isAccount,
        label: actor?.displayName ?? shortened,
        handle: actor?.handle ?? null,
        avatarUrl: actor?.avatarUrl ?? null,
        total: agg.total,
        gifts: agg.gifts,
        projectCount: agg.projects.size,
      };
    })
    .sort((a, b) => b.total - a.total || b.gifts - a.gifts);
}

// ---------------------------------------------------------------------------
// Zero-dependency Squarified Treemap (Bruls, Huizing, van Wijk)
// ---------------------------------------------------------------------------

export type TreemapRect<T> = {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
};

export function squarifyTreemap<T>(
  items: readonly { item: T; value: number }[],
  width: number,
  height: number,
): TreemapRect<T>[] {
  const positive = items.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
  const totalValue = positive.reduce((sum, d) => sum + d.value, 0);
  if (positive.length === 0 || totalValue <= 0 || width <= 0 || height <= 0) return [];

  const totalArea = width * height;
  const scaled = positive.map((d) => ({ item: d.item, area: (d.value / totalValue) * totalArea }));
  const out: TreemapRect<T>[] = [];

  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let idx = 0;

  const worstRatio = (row: readonly { area: number }[], side: number): number => {
    if (row.length === 0 || side <= 0) return Number.POSITIVE_INFINITY;
    const sum = row.reduce((s, r) => s + r.area, 0);
    const maxA = Math.max(...row.map((r) => r.area));
    const minA = Math.min(...row.map((r) => r.area));
    if (minA <= 0 || sum <= 0) return Number.POSITIVE_INFINITY;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
  };

  while (idx < scaled.length && w > 0.5 && h > 0.5) {
    const shortSide = Math.min(w, h);
    const row: { item: T; area: number }[] = [scaled[idx++]];
    let best = worstRatio(row, shortSide);

    while (idx < scaled.length) {
      const candidate = [...row, scaled[idx]];
      const nextRatio = worstRatio(candidate, shortSide);
      if (nextRatio <= best) {
        row.push(scaled[idx++]);
        best = nextRatio;
      } else {
        break;
      }
    }

    const rowSum = row.reduce((s, r) => s + r.area, 0);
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
// 3-Column Sankey Flow (Gift Size -> Recorder -> Top Projects)
// ---------------------------------------------------------------------------

export type FlowNode = { id: string; label: string; total: number; col: 0 | 1 | 2 };
export type FlowLink = { source: string; target: string; total: number };

export function computeFundingFlow(
  receipts: readonly CompactFundingReceipt[],
  actors: Record<string, FundingActorSummary>,
  projects: Record<string, FundingProjectSummary>,
  maxProjects = 10,
): { nodes: FlowNode[]; links: FlowLink[]; total: number } {
  const valid = receipts.filter((r) => r.value !== null && r.value > 0);
  if (valid.length === 0) return { nodes: [], links: [], total: 0 };

  // Rank projects so smaller tail folds into "Other projects".
  const projTotals = new Map<string, number>();
  for (const r of valid) {
    const key = r.forUri ?? "__direct__";
    projTotals.set(key, (projTotals.get(key) ?? 0) + (r.value ?? 0));
  }
  const topProjectKeys = new Set(
    [...projTotals.entries()]
      .filter(([k]) => k !== "__direct__")
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxProjects)
      .map(([k]) => k),
  );

  // Rank recorders so small tail folds into "Other recorders".
  const recTotals = new Map<string, number>();
  for (const r of valid) {
    const key =
      r.provenance === "funder"
        ? "__funder__"
        : r.provenance === "recipient"
          ? "__recipient__"
          : r.recorderDid;
    recTotals.set(key, (recTotals.get(key) ?? 0) + (r.value ?? 0));
  }
  const topRecKeys = new Set(
    [...recTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => k),
  );

  const nodeTotals = new Map<string, FlowNode>();
  const linkTotals = new Map<string, FlowLink>();
  let total = 0;

  const addNode = (id: string, label: string, col: 0 | 1 | 2, val: number) => {
    const existing = nodeTotals.get(id);
    if (existing) existing.total += val;
    else nodeTotals.set(id, { id, label, total: val, col });
  };
  const addLink = (source: string, target: string, val: number) => {
    const key = `${source}->${target}`;
    const existing = linkTotals.get(key);
    if (existing) existing.total += val;
    else linkTotals.set(key, { source, target, total: val });
  };

  for (const r of valid) {
    const val = r.value ?? 0;
    total += val;

    const sizeLabel = giftSizeBucket(val);
    const sizeId = `size:${sizeLabel}`;
    addNode(sizeId, sizeLabel, 0, val);

    const rawRec =
      r.provenance === "funder"
        ? "__funder__"
        : r.provenance === "recipient"
          ? "__recipient__"
          : r.recorderDid;
    const recKey = topRecKeys.has(rawRec) ? rawRec : "__other_rec__";
    const recLabel =
      recKey === "__funder__"
        ? "Funder recorded"
        : recKey === "__recipient__"
          ? "Recipient recorded"
          : recKey === "__other_rec__"
            ? "Other platforms"
            : (actors[recKey]?.displayName ?? recKey);
    const recId = `rec:${recKey}`;
    addNode(recId, recLabel, 1, val);

    const projKey =
      r.forUri && topProjectKeys.has(r.forUri)
        ? r.forUri
        : r.forUri
          ? "__other_proj__"
          : "__direct__";
    const projLabel =
      projKey === "__other_proj__"
        ? "Other projects"
        : projKey === "__direct__"
          ? "Direct to account"
          : (projects[projKey]?.title ?? "Untitled project");
    const projId = `proj:${projKey}`;
    addNode(projId, projLabel, 2, val);

    addLink(sizeId, recId, val);
    addLink(recId, projId, val);
  }

  const sizeIndex = new Map<string, number>(GIFT_SIZE_ORDER.map((label, i) => [label, i]));
  const nodes = [...nodeTotals.values()].sort((a, b) => {
    if (a.col !== b.col) return a.col - b.col;
    if (a.col === 0) {
      return (sizeIndex.get(a.label) ?? 99) - (sizeIndex.get(b.label) ?? 99);
    }
    return b.total - a.total;
  });

  return { nodes, links: [...linkTotals.values()], total };
}

// ---------------------------------------------------------------------------
// Daily / Weekly Timeline Binning
// ---------------------------------------------------------------------------

export type TimelinePoint = {
  day: string;
  label: string;
  total: number;
  cumulative: number;
  gifts: number;
};

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function buildFundingTimeline(receipts: readonly CompactFundingReceipt[]): TimelinePoint[] {
  const byDay = new Map<string, { total: number; gifts: number }>();
  for (const r of receipts) {
    if (r.time <= 0 || r.value === null) continue;
    const day = new Date(r.time).toISOString().slice(0, 10);
    const bucket = byDay.get(day) ?? { total: 0, gifts: 0 };
    bucket.total += r.value;
    bucket.gifts += 1;
    byDay.set(day, bucket);
  }
  const sorted = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  let cumulative = 0;
  return sorted.map(([day, stats]) => {
    cumulative += stats.total;
    const d = new Date(`${day}T00:00:00.000Z`);
    return {
      day,
      label: Number.isNaN(d.getTime()) ? day : SHORT_DAY.format(d),
      total: stats.total,
      cumulative,
      gifts: stats.gifts,
    };
  });
}
