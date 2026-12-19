// Auto-binned timeline series and date formatting for /funding.

import type {
  DecodedReceipt,
  FundingTimeRange,
  TimelineGranularity,
  TimelinePoint,
  TimelineSeries,
} from "./funding-types";

const SECONDS_PER_DAY = 86_400;
const DAILY_BIN_MAX_DAYS = 120;
const WEEKLY_BIN_MAX_DAYS = 400;
const MAX_CONTINUOUS_MONTHS = 60;
const MAX_TIMELINE_UNIX_SEC = Math.floor(Date.UTC(2100, 0, 1) / 1000);

function isSaneUnixSec(unixSec: number): boolean {
  return Number.isFinite(unixSec) && unixSec > 0 && unixSec < MAX_TIMELINE_UNIX_SEC;
}

const SHORT_DAY_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const SHORT_DAY_YEAR_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH_YEAR_FMT = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function weekStartIso(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const day = d.getUTCDay();
  const diff = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

export function buildFundingTimeline(
  receipts: readonly DecodedReceipt[],
  range: FundingTimeRange,
): TimelineSeries {
  let minSec = Number.POSITIVE_INFINITY;
  let maxSec = 0;
  for (const r of receipts) {
    if (!isSaneUnixSec(r.unixSec)) continue;
    if (r.unixSec < minSec) minSec = r.unixSec;
    if (r.unixSec > maxSec) maxSec = r.unixSec;
  }
  if (!Number.isFinite(minSec) || maxSec <= 0) {
    return { granularity: "day", points: [] };
  }

  const spanDays = (maxSec - minSec) / SECONDS_PER_DAY;
  const multiYear =
    new Date(minSec * 1000).getUTCFullYear() !== new Date(maxSec * 1000).getUTCFullYear();
  const granularity: TimelineGranularity =
    range !== "all" || spanDays <= DAILY_BIN_MAX_DAYS
      ? "day"
      : spanDays <= WEEKLY_BIN_MAX_DAYS
        ? "week"
        : "month";

  const buckets = new Map<string, { total: number; gifts: number }>();
  for (const r of receipts) {
    if (!isSaneUnixSec(r.unixSec)) continue;
    const key =
      granularity === "month"
        ? new Date(r.unixSec * 1000).toISOString().slice(0, 7)
        : granularity === "week"
          ? weekStartIso(r.unixSec)
          : new Date(r.unixSec * 1000).toISOString().slice(0, 10);
    const bucket = buckets.get(key) ?? { total: 0, gifts: 0 };
    bucket.total += r.value;
    bucket.gifts += 1;
    buckets.set(key, bucket);
  }

  const sorted = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  // For monthly spans, fill intermediate zero-volume calendar months so cumulative
  // slope stays proportional to real calendar time.
  let entries: [string, { total: number; gifts: number }][] = sorted;
  if (granularity === "month" && sorted.length >= 2) {
    const [startY, startM] = sorted[0][0].split("-").map(Number);
    const [endY, endM] = sorted[sorted.length - 1][0].split("-").map(Number);
    const totalMonths = (endY - startY) * 12 + (endM - startM) + 1;
    if (totalMonths > sorted.length && totalMonths <= MAX_CONTINUOUS_MONTHS) {
      entries = [];
      for (let i = 0; i < totalMonths; i++) {
        const y = startY + Math.floor((startM - 1 + i) / 12);
        const m = ((startM - 1 + i) % 12) + 1;
        const key = `${y}-${String(m).padStart(2, "0")}`;
        entries.push([key, buckets.get(key) ?? { total: 0, gifts: 0 }]);
      }
    }
  }

  let cumulative = 0;
  const points: TimelinePoint[] = [];
  for (const [key, stats] of entries) {
    const d = new Date(
      granularity === "month" ? `${key}-01T00:00:00.000Z` : `${key}T00:00:00.000Z`,
    );
    if (Number.isNaN(d.getTime())) continue;
    cumulative += stats.total;
    const label =
      granularity === "month"
        ? MONTH_YEAR_FMT.format(d)
        : multiYear
          ? SHORT_DAY_YEAR_FMT.format(d)
          : SHORT_DAY_FMT.format(d);
    const fullLabel =
      granularity === "month"
        ? MONTH_YEAR_FMT.format(d)
        : granularity === "week"
          ? `Week of ${SHORT_DAY_YEAR_FMT.format(d)}`
          : SHORT_DAY_YEAR_FMT.format(d);
    points.push({ key, label, fullLabel, total: stats.total, cumulative, gifts: stats.gifts });
  }

  return { granularity, points };
}

export function formatReceiptDate(unixSec: number, includeYear: boolean): string {
  if (!isSaneUnixSec(unixSec)) return "–";
  const d = new Date(unixSec * 1000);
  if (Number.isNaN(d.getTime())) return "–";
  return includeYear ? SHORT_DAY_YEAR_FMT.format(d) : SHORT_DAY_FMT.format(d);
}
