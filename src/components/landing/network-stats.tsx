import NetworkStatsView from "@/components/landing/network-stats-view";
import { getNetworkCounts } from "@/lib/hypercerts/queries";

const count = (value: { value: number; capped: boolean } | null) =>
  value ?? { value: null, capped: false };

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

/** Compact live network register, cached remotely ("—" for a count that failed). */
export default async function NetworkStats() {
  const counts = await getNetworkCounts();
  return (
    <NetworkStatsView
      items={[
        {
          key: "accounts",
          label: "Accounts",
          href: "/explore/accounts",
          ...count(counts.people),
        },
        {
          key: "organizations",
          label: "Organizations",
          href: "/explore/accounts?type=organizations",
          ...count(counts.organizations),
        },
        {
          key: "projects",
          label: "Projects",
          href: "/explore/projects",
          accent: "pine",
          ...count(counts.projects),
        },
        {
          key: "activities",
          label: "Activities",
          accent: "ochre",
          ...count(counts.activities),
        },
        {
          key: "endorsements",
          label: "Endorsements",
          accent: "indigo",
          ...count(counts.endorsements),
        },
      ]}
    />
  );
}
