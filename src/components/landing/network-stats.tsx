// Landing page, section 04: reads the network's live counts.

import NetworkStatsView from "@/components/landing/network-stats-view";
import { getNetworkCounts } from "@/server/hypercerts/queries";

/** Height-preserving placeholder while network counts stream in. */
export function NetworkStatsSkeleton() {
  return (
    <section className="lp-frame lp-block" aria-hidden="true">
      <div className="lp-panel lp-panel-pad">
        <div className="lp-stats__skeleton" />
      </div>
    </section>
  );
}

/** Compact live network register ("—" for a count that failed). */
export default async function NetworkStats() {
  const counts = await getNetworkCounts();
  return (
    <NetworkStatsView
      items={[
        {
          key: "accounts",
          label: "Accounts",
          href: "/explore/accounts",
          value: counts.accounts,
        },
        {
          key: "organizations",
          label: "Organizations",
          href: "/explore/accounts?type=organizations",
          value: counts.organizations,
        },
        {
          key: "projects",
          label: "Projects",
          href: "/explore/projects",
          accent: "pine",
          value: counts.projects,
        },
        {
          key: "badges",
          label: "Badges",
          accent: "ochre",
          value: counts.badges,
        },
        {
          key: "endorsements",
          label: "Endorsements",
          accent: "indigo",
          value: counts.endorsements,
        },
      ]}
    />
  );
}
