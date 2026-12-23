"use client";

// Shared Accounts leaderboards ("Top named funders" & "Top recipients") for /funding:
// - Uses avatarOf (square for organizations, circle for people)
// - Preserves full org/person names with CSS ellipsis (only shortening EVM addresses)
// - Clean right-aligned tabular Instrument Sans amounts matching /graph's account rail

import { Avatar, Card, Heading, Text } from "@hypercerts-org/ui-react";
import { avatarOf } from "@/components/actor";
import { Empty } from "@/components/empty";
import { Users } from "@/components/icons";
import { IntentLink } from "@/components/intent-link";
import { formatCount, formatCurrency } from "@/lib/format";
import type { AccountFundingRank } from "@/lib/network/funding-types";
import { actorHref } from "@/lib/routes";
import { isDid, isEvmAddress } from "@/lib/validate";

function AccountLeaderboard({
  title,
  emptyTitle,
  entries,
  totalCount,
  currency,
  showProjects,
  onSelectAccount,
}: {
  title: string;
  emptyTitle: string;
  entries: readonly AccountFundingRank[];
  totalCount: number;
  currency: string;
  showProjects: boolean;
  onSelectAccount: (key: string) => void;
}) {
  return (
    <Card variant="panel" className="network-inspector-card">
      <div className="network-funding-card-head">
        <Heading level={2} size="heading">
          {title}
        </Heading>
        <Text size="body-sm" tone="muted">
          {formatCount(totalCount)} total
        </Text>
      </div>

      {entries.length === 0 ? (
        <Empty icon={Users} title={emptyTitle} />
      ) : (
        <ol className="network-rank-list">
          {entries.map((entry) => {
            const avatarProps = avatarOf({
              displayName: entry.label,
              handle: entry.handle,
              avatarUrl: entry.avatarUrl,
              isOrganization: entry.isOrganization,
            });
            const isIdentifier =
              isDid(entry.label) || (!entry.isAccount && isEvmAddress(entry.key));
            const amountText = formatCurrency(entry.total, currency, {
              wholeAboveThousand: true,
            });

            return (
              <li key={entry.key} className="network-rank-row">
                <div className="network-rank-identity">
                  <Avatar {...avatarProps} size="sm" />
                  <div className="network-rank-copy">
                    {entry.isAccount ? (
                      <IntentLink
                        href={actorHref({ did: entry.key, handle: entry.handle })}
                        className={
                          isIdentifier ? "network-rank-link network-rank-mono" : "network-rank-link"
                        }
                      >
                        {entry.label}
                      </IntentLink>
                    ) : (
                      <span
                        className={
                          isIdentifier ? "network-rank-name network-rank-mono" : "network-rank-name"
                        }
                        title={entry.key}
                      >
                        {entry.label}
                      </span>
                    )}
                    <span className="network-rank-meta">
                      {formatCount(entry.gifts, "receipt", "receipts")}
                      {showProjects && entry.projectCount > 0
                        ? ` · ${formatCount(entry.projectCount, "project", "projects")}`
                        : ""}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="network-rank-amount"
                  aria-label={`Filter receipts for ${entry.label}, ${amountText}`}
                  title="Filter receipts by this account"
                  onClick={() => onSelectAccount(entry.key)}
                >
                  {amountText}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

export function FundingAccountsView({
  funders,
  totalFunders,
  recipients,
  totalRecipients,
  currency,
  onSelectAccount,
}: {
  funders: readonly AccountFundingRank[];
  totalFunders: number;
  recipients: readonly AccountFundingRank[];
  totalRecipients: number;
  currency: string;
  onSelectAccount: (key: string) => void;
}) {
  return (
    <div className="network-two-col">
      <AccountLeaderboard
        title="Top named funders"
        emptyTitle="No named funders in this selection"
        entries={funders}
        totalCount={totalFunders}
        currency={currency}
        showProjects
        onSelectAccount={onSelectAccount}
      />
      <AccountLeaderboard
        title="Top recipients"
        emptyTitle="No named recipients in this selection"
        entries={recipients}
        totalCount={totalRecipients}
        currency={currency}
        showProjects={false}
        onSelectAccount={onSelectAccount}
      />
    </div>
  );
}
