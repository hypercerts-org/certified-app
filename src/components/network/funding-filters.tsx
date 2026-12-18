"use client";

// Headline stats strip, "Confirmed by" provenance chip controls (desktop bar +
// mobile Filters sheet), currency switcher, and Search + Time Range toolbar.

import {
  Button,
  Eyebrow,
  ResponsiveDialog,
  SearchInput,
  SegmentedControl,
  Text,
} from "@hypercerts-org/ui-react";
import { CheckCircle, Filter, Shield, X } from "@/components/icons";
import { formatCount, formatCurrency, nameOf, plural } from "@/lib/format";
import { isDefaultConfirmSelection } from "@/lib/network/funding-model";
import type {
  CurrencyBucket,
  DecodedFundingDataset,
  FundingConfirmRole,
  FundingSummary,
  FundingTimeRange,
} from "@/lib/network/funding-types";

const TIME_RANGE_OPTIONS: { value: FundingTimeRange; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "90d", label: "90 days" },
  { value: "30d", label: "30 days" },
];

const EXTRA_ROLES: readonly {
  role: Exclude<FundingConfirmRole, "platform">;
  label: string;
  verified?: boolean;
}[] = [
  { role: "both", label: "Both sides", verified: true },
  { role: "sender", label: "Funder only" },
  { role: "recipient", label: "Recipient only" },
  { role: "other", label: "Other publishers" },
];

function CurrencySwitch({
  currencies,
  currency,
  onChange,
}: {
  currencies: readonly CurrencyBucket[];
  currency: string;
  onChange: (currency: string) => void;
}) {
  return (
    <SegmentedControl
      label="Currency"
      value={currency}
      onChange={onChange}
      options={currencies.slice(0, 5).map((c) => ({
        value: c.currency,
        label: `${c.currency} (${formatCount(c.count)})`,
      }))}
    />
  );
}

export function FundingStatsStrip({
  summary,
  currency,
  currencies,
  otherCurrencies,
  capped,
  unlistedTokenCount,
  inKindCount,
  filterBadgeCount,
  onCurrencyChange,
  onOpenMobileFilters,
}: {
  summary: FundingSummary;
  currency: string;
  currencies: readonly CurrencyBucket[];
  otherCurrencies: readonly CurrencyBucket[];
  capped: boolean;
  unlistedTokenCount: number;
  inKindCount: number;
  filterBadgeCount: number;
  onCurrencyChange: (currency: string) => void;
  onOpenMobileFilters: () => void;
}) {
  const plus = capped ? "+" : "";
  const received = `${formatCurrency(summary.total, currency, { wholeAboveThousand: true })}${plus}`;
  const countStr = (n: number) => `${formatCount(n)}${plus}`;

  const stats = [
    { value: received, label: `Received (${currency})` },
    {
      value: countStr(summary.gifts),
      label: capped ? "Contributions" : plural(summary.gifts, "Contribution", "Contributions"),
    },
    {
      value: countStr(summary.projects),
      label: capped ? "Projects" : plural(summary.projects, "Project", "Projects"),
    },
    {
      value: countStr(summary.namedDonors),
      label: capped
        ? "Named supporters"
        : plural(summary.namedDonors, "Named supporter", "Named supporters"),
    },
    { value: countStr(summary.anonymousGifts), label: "Anonymous" },
  ];

  return (
    <div className="network-funding-overview">
      <div className="network-funding-desktop-only">
        <div className="network-funding-stats-row">
          <div className="funding-stats">
            {stats.map((stat) => (
              <div key={stat.label} className="funding-stat">
                <span className="funding-stat-value">{stat.value}</span>
                <Text as="span" size="body-sm" tone="muted">
                  {stat.label}
                </Text>
              </div>
            ))}
          </div>

          {currencies.length > 1 && (
            <div className="network-funding-currency-inline">
              <CurrencySwitch
                currencies={currencies}
                currency={currency}
                onChange={onCurrencyChange}
              />
            </div>
          )}
        </div>

        {(otherCurrencies.length > 0 || unlistedTokenCount > 0 || inKindCount > 0) && (
          <Text as="p" size="body-sm" tone="muted" className="network-funding-footnote">
            Totals count {currency} only.
            {otherCurrencies.length > 0 &&
              ` Also in this selection: ${otherCurrencies
                .slice(0, 4)
                .map(
                  (c) =>
                    `${formatCurrency(c.total, c.currency, { wholeAboveThousand: true })} (${formatCount(c.count)})`,
                )
                .join(", ")}.`}
            {unlistedTokenCount > 0 &&
              ` ${formatCount(unlistedTokenCount, "unlisted token receipt", "unlisted token receipts")} excluded from totals.`}
            {inKindCount > 0 &&
              ` ${formatCount(inKindCount, "unpriced receipt", "unpriced receipts")} not totaled.`}
          </Text>
        )}
      </div>

      {/* Compact mobile summary + Filters trigger */}
      <div className="network-funding-phone-only">
        <div className="network-funding-phone-bar">
          <p className="network-funding-phone-summary">
            <strong>{received}</strong> ·{" "}
            {formatCount(summary.gifts, "contribution", "contributions")} ·{" "}
            {formatCount(summary.projects, "project", "projects")}
          </p>
          <Button size="sm" variant="secondary" onClick={onOpenMobileFilters}>
            <Filter size={15} aria-hidden />
            Filters{filterBadgeCount > 0 ? ` (${filterBadgeCount})` : ""}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmedByChips({
  decoded,
  roles,
  selectedPlatforms,
  roleCounts,
  platformCounts,
  shownCount,
  onToggleRole,
  onTogglePlatform,
  onSelectAllPlatforms,
  onReset,
}: {
  decoded: DecodedFundingDataset;
  roles: ReadonlySet<FundingConfirmRole>;
  selectedPlatforms: ReadonlySet<string>;
  roleCounts: Record<FundingConfirmRole, number>;
  platformCounts: Record<string, number>;
  shownCount: number;
  onToggleRole: (role: FundingConfirmRole) => void;
  onTogglePlatform: (did: string) => void;
  onSelectAllPlatforms: () => void;
  onReset: () => void;
}) {
  const isDefault = isDefaultConfirmSelection(roles, selectedPlatforms);
  const allPlatformsActive = roles.has("platform") && selectedPlatforms.size === 0;

  return (
    <div className="network-confirmed-wrap">
      <fieldset className="feed-kind-bar network-kind-bar network-confirmed-fieldset">
        <legend className="visually-hidden">Confirmed by</legend>
        <span className="network-confirmed-label" aria-hidden="true">
          <Shield size={14} aria-hidden />
          <span>Confirmed by</span>
        </span>

        {decoded.platforms.length > 1 && (
          <button
            type="button"
            className="feed-kind-chip network-kind-chip"
            aria-pressed={allPlatformsActive}
            onClick={onSelectAllPlatforms}
          >
            <CheckCircle size={13} className="network-chip-verified" aria-hidden />
            <span className="network-kind-label">All platforms</span>
            <span className="network-kind-count">({formatCount(roleCounts.platform)})</span>
          </button>
        )}

        {decoded.platforms.map((plat) => {
          const singlePlatform = decoded.platforms.length < 2;
          const active =
            roles.has("platform") && (singlePlatform || selectedPlatforms.has(plat.did));
          const count = platformCounts[plat.did] ?? 0;
          return (
            <button
              key={plat.did}
              type="button"
              className="feed-kind-chip network-kind-chip"
              aria-pressed={active}
              onClick={() =>
                singlePlatform ? onToggleRole("platform") : onTogglePlatform(plat.did)
              }
            >
              <CheckCircle size={13} className="network-chip-verified" aria-hidden />
              <span className="network-kind-label">{plat.label}</span>
              <span className="network-kind-count">({formatCount(count)})</span>
            </button>
          );
        })}

        {EXTRA_ROLES.map(({ role, label, verified }) => {
          const count = roleCounts[role];
          const active = roles.has(role);
          return (
            <button
              key={role}
              type="button"
              className="feed-kind-chip network-kind-chip"
              aria-pressed={active}
              onClick={() => onToggleRole(role)}
            >
              {verified ? (
                <CheckCircle size={13} className="network-chip-verified" aria-hidden />
              ) : (
                <span className="network-swatch network-swatch-muted" aria-hidden />
              )}
              <span className="network-kind-label">{label}</span>
              <span className="network-kind-count">({formatCount(count)})</span>
            </button>
          );
        })}

        {!isDefault && (
          <button type="button" className="network-reset-link" onClick={onReset}>
            Back to default
          </button>
        )}
      </fieldset>

      <p className="visually-hidden" aria-live="polite">
        Showing {formatCount(shownCount, "funding receipt", "funding receipts")} in this selection.
      </p>
    </div>
  );
}

export function FundingToolbar({
  decoded,
  query,
  range,
  projectUri,
  actorKey,
  onQueryChange,
  onRangeChange,
  onClearProject,
  onClearActor,
}: {
  decoded: DecodedFundingDataset;
  query: string;
  range: FundingTimeRange;
  projectUri: string | null;
  actorKey: string | null;
  onQueryChange: (q: string) => void;
  onRangeChange: (r: FundingTimeRange) => void;
  onClearProject: () => void;
  onClearActor: () => void;
}) {
  const actor = actorKey ? decoded.actorByDid.get(actorKey) : undefined;
  const actorLabel = actor ? nameOf(actor) : actorKey;

  return (
    <div className="network-toolbar">
      <SearchInput
        value={query}
        onChange={onQueryChange}
        debounceMs={120}
        label="Search funding receipts"
        placeholder="Search projects, funders, recipients…"
        className="explore-search network-funding-search"
      />

      <div className="network-toolbar-controls">
        {projectUri && (
          <button type="button" className="network-funding-pill" onClick={onClearProject}>
            <span>Project: {decoded.projectByUri.get(projectUri)?.title ?? "Selected"}</span>
            <X size={13} aria-hidden />
          </button>
        )}
        {actorKey && actorLabel && (
          <button type="button" className="network-funding-pill" onClick={onClearActor}>
            <span>Account: {actorLabel}</span>
            <X size={13} aria-hidden />
          </button>
        )}

        <SegmentedControl
          label="Time range"
          value={range}
          onChange={(next) => onRangeChange(next as FundingTimeRange)}
          options={TIME_RANGE_OPTIONS}
        />
      </div>
    </div>
  );
}

export function MobileFiltersDialog({
  open,
  onClose,
  currencies,
  currency,
  onCurrencyChange,
  range,
  onRangeChange,
  children,
}: {
  open: boolean;
  onClose: () => void;
  currencies: readonly CurrencyBucket[];
  currency: string;
  onCurrencyChange: (currency: string) => void;
  range: FundingTimeRange;
  onRangeChange: (range: FundingTimeRange) => void;
  children: React.ReactNode;
}) {
  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      title="Funding filters"
      footer={
        <Button size="sm" variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="network-funding-sheet-body">
        {currencies.length > 1 && (
          <div className="network-funding-sheet-group">
            <Eyebrow as="p">Currency</Eyebrow>
            <CurrencySwitch
              currencies={currencies}
              currency={currency}
              onChange={onCurrencyChange}
            />
          </div>
        )}

        <div className="network-funding-sheet-group">
          <Eyebrow as="p">Time range</Eyebrow>
          <SegmentedControl
            label="Time range"
            value={range}
            onChange={(next) => onRangeChange(next as FundingTimeRange)}
            options={TIME_RANGE_OPTIONS}
          />
        </div>

        <div className="network-funding-sheet-group">{children}</div>
      </div>
    </ResponsiveDialog>
  );
}
