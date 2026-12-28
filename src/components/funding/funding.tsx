// Funding on a page: the figures (received, gifts, donors), then the ledger.
// Used by a profile's Funding tab and by project and activity pages.

import { Skeleton, Text } from "@hypercerts-org/ui-react";
import { Suspense } from "react";
import { Ledger, type LedgerOmit } from "@/components/funding/receipts";
import { skeletonSlots } from "@/components/records/cards";
import { ProfileTabs, SegmentedLinksSkeleton } from "@/components/ui/route-tabs";
import { StatRow } from "@/components/ui/stat-row";
import { formatCount } from "@/lib/format";
import { getFundingSummary, getReceipts, type ReceiptFilter } from "@/server/hypercerts/queries";
import type { Profile } from "@/server/routing/profile-route";

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="funding-stat">
      <span className="funding-stat-value">{value}</span>
      <Text as="span" size="body-sm" tone="muted">
        {label}
      </Text>
    </div>
  );
}

function joinList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The figures: the total in each currency, gifts and donors ("+" when not all were counted). */
async function FundingStats({
  summary: summaryPromise,
  label,
  omit,
}: {
  summary: ReturnType<typeof getFundingSummary>;
  label: string;
  omit: LedgerOmit[];
}) {
  const summary = await summaryPromise;
  // Self-reported figures, kept out of the headline: what the sender recorded
  // itself on given views, what only the recipient recorded on received ones.
  const selfReported =
    summary.senderRecordedGifts > 0
      ? {
          label: "Recorded by sender",
          gifts: summary.senderRecordedGifts,
          totals: summary.senderRecordedTotals,
        }
      : {
          label: "Recorded by recipient only",
          gifts: summary.recipientOnlyGifts,
          totals: summary.recipientOnlyTotals,
        };
  if (summary.gifts === 0 && selfReported.gifts === 0) return null;
  const [main, ...others] = summary.totals;
  const [selfMain, ...selfOthers] = selfReported.totals;
  const plus = summary.capped ? "+" : "";
  const count = (n: number) => `${formatCount(n)}${plus}`;
  const headlineLabel =
    summary.recordedBy.length > 0 ? `${label} (${joinList(summary.recordedBy)})` : label;
  return (
    <div className="funding-stats">
      {summary.gifts > 0 && (
        <>
          <Stat value={main ? `${main.amount}${plus}` : "—"} label={headlineLabel} />
          {others.map((total) => (
            <Stat
              key={total.currency}
              value={`${total.amount}${plus}`}
              label={`${label} in ${total.currency}`}
            />
          ))}
          {summary.otherCurrencyGifts > 0 && (
            <Stat
              value={count(summary.otherCurrencyGifts)}
              label={
                summary.otherCurrencyGifts === 1 && !summary.capped
                  ? "In other token"
                  : "In other tokens"
              }
            />
          )}
          <Stat
            value={count(summary.gifts)}
            label={summary.gifts === 1 && !summary.capped ? "Contribution" : "Contributions"}
          />
          {!omit.includes("from") && (
            <>
              <Stat
                value={count(summary.namedDonors)}
                label={
                  summary.namedDonors === 1 && !summary.capped
                    ? "Named supporter"
                    : "Named supporters"
                }
              />
              <Stat value={count(summary.anonymousGifts)} label="Anonymous" />
            </>
          )}
        </>
      )}
      {selfReported.gifts > 0 && (
        <>
          <Stat
            value={selfMain ? `${selfMain.amount}${plus}` : count(selfReported.gifts)}
            label={selfReported.label}
          />
          {selfOthers.map((total) => (
            <Stat
              key={`self-${total.currency}`}
              value={`${total.amount}${plus}`}
              label={`${selfReported.label} in ${total.currency}`}
            />
          ))}
        </>
      )}
    </div>
  );
}

function FundingStatsSkeleton() {
  return (
    <div className="funding-stats" aria-hidden>
      {skeletonSlots(3).map((slot) => (
        <Skeleton key={slot} variant="box" className="skeleton-stat" />
      ))}
    </div>
  );
}

/**
 * The figures and the ledger for receipts `filter` selects. `label` names
 * the total ("Received", "Given"); `omit` what every row would repeat. The
 * figures load on their own: adding up a large account takes a while, and
 * the ledger needn't wait for it.
 */
async function Funding({
  filter,
  label,
  omit,
  empty,
}: {
  filter: ReceiptFilter;
  label: string;
  omit: LedgerOmit[];
  empty: string;
}) {
  // Start the summary in parallel with the first page so cached/fast summaries
  // don't wait on a sequential round trip; slow ones still stream via Suspense.
  const summary = getFundingSummary(filter);
  summary.catch(() => {});
  const first = await getReceipts(filter);
  return (
    <div className="funding">
      {first.items.length > 0 && (
        <Suspense fallback={<FundingStatsSkeleton />}>
          <FundingStats summary={summary} label={label} omit={omit} />
        </Suspense>
      )}
      <Ledger
        filter={filter}
        initial={first}
        confirmationCapped={first.confirmationCapped}
        omit={omit}
        empty={empty}
      />
    </div>
  );
}

/** Funding on its way: the figures, then ledger rows. */
export function FundingSkeleton() {
  return (
    <div className="funding" aria-hidden>
      <div className="funding-stats">
        {skeletonSlots(3).map((slot) => (
          <Skeleton key={slot} variant="box" className="skeleton-stat" />
        ))}
      </div>
      <div className="ledger-skeleton">
        {skeletonSlots(5).map((slot) => (
          <Skeleton key={slot} variant="line" className="ledger-skeleton-row" />
        ))}
      </div>
    </div>
  );
}

/**
 * The funding recorded for a project or activity. Every row is for it, to its
 * organization: neither is repeated.
 */
export function RecordFunding({ uri }: { uri: string }) {
  return (
    <Funding filter={{ for: uri }} label="Received" omit={["to", "for"]} empty="No funding yet" />
  );
}

type Which = "received" | "given";

const FUNDING_TABS: Record<Which, { label: string; path: string }> = {
  received: { label: "Received", path: "/funding" },
  given: { label: "Given", path: "/funding/given" },
};

/**
 * A profile's Funding tab, `which` of its two lists: what the account received
 * and what it gave.
 */
export async function ProfileFunding({
  loading,
  which,
}: {
  loading: Promise<Profile>;
  which: Which;
}) {
  const { actor, base } = await loading;
  const did = actor.did;
  return (
    <div className="profile-list-page funding-page">
      <ProfileTabs
        label="Funding"
        variant="segmented"
        tabs={(Object.keys(FUNDING_TABS) as Which[]).map((key) => ({
          label: FUNDING_TABS[key].label,
          href: `${base}${FUNDING_TABS[key].path}`,
        }))}
      />
      {which === "received" && (
        <Funding
          filter={{ to: did }}
          label="Received"
          omit={["to"]}
          empty="No funding received yet"
        />
      )}
      {which === "given" && (
        <Funding
          filter={{ from: did }}
          label="Given"
          omit={["from"]}
          empty="No funding given yet"
        />
      )}
    </div>
  );
}

/** A Funding tab on its way. */
export function ProfileFundingSkeleton({ which }: { which: Which }) {
  return (
    <div className="profile-list-page funding-page">
      <SegmentedLinksSkeleton
        labels={Object.values(FUNDING_TABS).map((tab) => tab.label)}
        current={FUNDING_TABS[which].label}
      />
      <FundingSkeleton />
    </div>
  );
}

/**
 * The funding a profile or a record received, as one stat for its rail: the
 * received total, else the recipient's self-reported one. Nothing when there
 * is neither.
 */
export async function FundingStat({ filter, base }: { filter: ReceiptFilter; base: string }) {
  const summary = await getFundingSummary(filter);
  const [main] = summary.totals;
  const [selfMain] = summary.recipientOnlyTotals;
  if (!main && !selfMain) return null;
  const stat = main
    ? {
        label: "Received",
        value: `${main.amount}${summary.capped ? "+" : ""}`,
        href: `${base}/funding`,
        tone: "terracotta" as const,
      }
    : {
        label: "Self-reported",
        value: `${selfMain.amount}${summary.capped ? "+" : ""}`,
        href: `${base}/funding`,
      };
  return <StatRow label="Funding" stats={[stat]} />;
}
