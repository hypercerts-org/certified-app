// The column beside a project's or an activity's tabs, the same on every tab:
// what stays put. Its figures (RecordFigures) and its facts and permanent ID
// (RecordFacts), as a profile's column has the account's.

import { Card, CopyableId, Heading } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { type Stat, StatRow } from "@/components/ui/stat-row";
import type { AtUri } from "@/lib/records/identifiers";
import { type Count, getFundingSummary, getRecordBadgeCount } from "@/server/hypercerts/queries";

/** The badges figure, a record's or an account's: none when there are none. */
export const getBadgeStats = (badges: Count, base: string): Stat[] =>
  badges.value > 0
    ? [
        {
          label: badges.value === 1 && !badges.capped ? "Badge" : "Badges",
          value: badges,
          href: `${base}/badges`,
          tone: "indigo",
        },
      ]
    : [];

/** A record's activities, badges and funding. */
export async function RecordFigures({
  uri,
  base,
  activities = 0,
}: {
  uri: AtUri;
  base: string;
  /** A project's activities; an activity has none. */
  activities?: number;
}) {
  await connection(); // per visit: not in the cached page
  const [badges, funding] = await Promise.all([
    getRecordBadgeCount(uri),
    getFundingSummary({ for: uri }),
  ]);
  const stats: Stat[] = [];
  if (activities > 0) {
    stats.push({
      label: activities === 1 ? "Activity" : "Activities",
      value: activities,
      href: `${base}/activities`,
      tone: "pine",
    });
  }
  stats.push(...getBadgeStats(badges, base));
  return <InNumbers stats={stats} funding={funding} base={base} />;
}

/** Profiles and records share a rail. Self-reported amounts never enter the received total. */
export function InNumbers({
  stats,
  funding,
  base,
}: {
  stats: Stat[];
  funding: Awaited<ReturnType<typeof getFundingSummary>>;
  base: string;
}) {
  const received = funding.totals[0];
  const total = received ?? funding.recipientOnlyTotals[0];
  if (!stats.length && !total) return null;
  return (
    <Card variant="panel" className="overview-box rail-card">
      <Heading level={2} size="heading">
        In numbers
      </Heading>
      <div className="rail-figures">
        {stats.length > 0 && <StatRow label="In numbers" stats={stats} />}
        {total && (
          <StatRow
            label="Funding"
            stats={[
              {
                label: received ? "Received" : "Self-reported",
                value: total.amount,
                href: `${base}/funding`,
                tone: received ? "terracotta" : undefined,
              },
            ]}
          />
        )}
      </div>
    </Card>
  );
}

/** What the record is ("Project", "Activity"): facts with a value, then its permanent ID. */
export function RecordFacts({
  title,
  uri,
  facts,
}: {
  title: string;
  uri: AtUri;
  facts: [label: string, value: string | null][];
}) {
  return (
    <Card variant="panel" className="overview-box rail-card">
      <Heading level={2} size="heading">
        {title}
      </Heading>
      <dl className="facts">
        {facts.map(([label, value]) =>
          value ? (
            <div key={label} className="fact">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
        <div className="fact">
          <dt>Permanent ID</dt>
          <dd>
            <CopyableId value={uri} label="Permanent ID" wrap />
          </dd>
        </div>
      </dl>
    </Card>
  );
}
