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
    if (r.unixSec <= 0) continue;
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
    if (r.unixSec <= 0) continue;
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
  let cumulative = 0;
  const points: TimelinePoint[] = sorted.map(([key, stats]) => {
    cumulative += stats.total;
    const d = new Date(
      granularity === "month" ? `${key}-01T00:00:00.000Z` : `${key}T00:00:00.000Z`,
    );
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
    return { key, label, fullLabel, total: stats.total, cumulative, gifts: stats.gifts };
  });

  return { granularity, points };
}

export function formatReceiptDate(unixSec: number, includeYear: boolean): string {
  if (unixSec <= 0) return "–";
  const d = new Date(unixSec * 1000);
  return includeYear ? SHORT_DAY_YEAR_FMT.format(d) : SHORT_DAY_FMT.format(d);
}
