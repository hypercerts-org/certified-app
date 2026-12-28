"use client";

// Funding receipts as a ledger, compact enough for the content column: when;
// from and to, what it was for as a line under whoever received it (or under
// the giver, when "to" is left out); the amount, with its kind and the
// platform that confirmed it (the account that recorded the receipt) under
// it. Columns every row would repeat are left out (`omit`). An onchain
// payment links to its transaction. A page loads at a time ("Load more").

import { Banner, IdentityLink } from "@hypercerts-org/ui-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { identityOf } from "@/components/accounts/actor";
import { ChevronRight, ExternalLink, Funding } from "@/components/icons";
import { Empty } from "@/components/ui/empty";
import { IntentLink } from "@/components/ui/intent-link";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { actorHref, receiptHref } from "@/lib/navigation/routes";
import { fetchJson, queryKeys } from "@/lib/query-keys";
import { isEvmAddress } from "@/lib/records/validate";
import type { ReceiptFilter, ReceiptRow } from "@/server/hypercerts/queries";
import type { ActorCard, Page, ReceiptParty } from "@/server/hypercerts/views";

/** What a ledger leaves out: what every row would repeat (a project's page: to and for). */
export type LedgerOmit = "from" | "to" | "for" | "by";

type ReceiptPage = Page<ReceiptRow> & { confirmationCapped?: boolean };

/** What the gift was for, as a line under a party. */
function For({ row }: { row: ReceiptRow }) {
  if (!row.forHref) return null;
  return (
    <span className="ledger-for">
      for{" "}
      <IntentLink href={row.forHref} dir="auto">
        {row.forTitle}
      </IntentLink>
    </span>
  );
}

function Party({ party, actor }: { party: ReceiptParty; actor: ActorCard | null }) {
  if (actor)
    return (
      <IdentityLink {...identityOf(actor)} href={actorHref(actor)} className="ledger-account" />
    );
  if (party.kind === "anonymous") return <span className="ledger-anonymous">Anonymous</span>;
  if (party.kind === "text") {
    // A wallet address, shortened the way wallets show them.
    const short = isEvmAddress(party.value)
      ? `${party.value.slice(0, 6)}…${party.value.slice(-4)}`
      : party.value;
    return (
      <span className="ledger-mono" title={party.value}>
        {short}
      </span>
    );
  }
  return <span className="ledger-mono">{party.did}</span>;
}

export function Ledger({
  filter,
  initial,
  confirmationCapped: initialConfirmationCapped = initial.confirmationCapped ?? false,
  omit,
  empty,
}: {
  filter: ReceiptFilter;
  initial: ReceiptPage;
  confirmationCapped?: boolean;
  omit: LedgerOmit[];
  empty: string;
}) {
  const pageUrl = useCallback(
    (cursor: string) =>
      `/api/receipts?${new URLSearchParams({ ...(filter as Record<string, string>), cursor })}`,
    [filter],
  );
  const query = useInfiniteQuery({
    queryKey: queryKeys.cursorPages(pageUrl(""), initial.cursor, null),
    queryFn: ({ pageParam, signal }) => fetchJson<ReceiptPage>(pageUrl(pageParam), { signal }),
    initialPageParam: initial.cursor ?? "",
    getNextPageParam: (last) => last.cursor ?? undefined,
    enabled: false,
    staleTime: "static",
  });

  const seen = new Set<string>();
  const pages = [initial, ...(query.data?.pages ?? [])];
  const items = pages
    .flatMap((page) => page.items)
    .filter((row) => {
      if (seen.has(row.uri)) return false;
      seen.add(row.uri);
      return true;
    });
  const hasMore = query.data ? query.hasNextPage : initial.cursor != null;
  const loading = query.isFetching;
  const error = query.isError ? query.error.message : null;
  const loadMore = () => void (query.data ? query.fetchNextPage() : query.refetch());
  const confirmationCapped =
    initialConfirmationCapped || pages.some((page) => Boolean(page.confirmationCapped));

  if (items.length === 0 && !hasMore) return <Empty icon={Funding} title={empty} />;
  const show = (column: LedgerOmit) => !omit.includes(column);
  // "For" goes under whoever received the gift, else under the giver.
  const forUnder = show("for") ? (show("to") ? "to" : "from") : null;
  return (
    <div className="stack">
      {confirmationCapped && (
        <Banner tone="info">
          Some counterparty confirmations could not all be checked, so a few receipts may not show
          as confirmed by both sides.
        </Banner>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard-scrollable overflow region */}
      <section className="ledger-scroll" tabIndex={0} aria-label="Funding receipts">
        <table className="ledger">
          <caption className="visually-hidden">Funding receipts</caption>
          <thead>
            <tr>
              <th scope="col">When</th>
              {show("from") && <th scope="col">From</th>}
              {show("to") && <th scope="col">To</th>}
              <th scope="col" className="ledger-amount">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => {
              const href = receiptHref(row.uri);
              return (
                <tr key={row.uri}>
                  <td className="ledger-when" title={row.dateTimeLabel ?? undefined}>
                    <IntentLink
                      href={href}
                      className="ledger-when-link"
                      aria-label={
                        row.shortDateLabel
                          ? `View receipt from ${row.dateTimeLabel ?? row.shortDateLabel}`
                          : "View funding receipt"
                      }
                    >
                      {row.shortDateLabel ?? "—"}
                    </IntentLink>
                  </td>
                  {show("from") && (
                    <td>
                      <span className="ledger-party">
                        <Party party={row.from} actor={row.fromActor} />
                        {forUnder === "from" && <For row={row} />}
                      </span>
                    </td>
                  )}
                  {show("to") && (
                    <td>
                      <span className="ledger-party">
                        <Party party={row.to} actor={row.toActor} />
                        {forUnder === "to" && <For row={row} />}
                      </span>
                    </td>
                  )}
                  <td className="ledger-amount">
                    <IntentLink href={href} className="ledger-value ledger-receipt-link">
                      <span>{row.amount ?? "Receipt"}</span>
                      <ChevronRight size={14} className="ledger-receipt-chevron" aria-hidden />
                    </IntentLink>
                    <span className="ledger-detail">
                      {row.type}
                      {show("by") &&
                        (row.provenance === "recipient" ? (
                          <span>
                            {row.type ? "recorded by recipient" : "Recorded by recipient"}
                          </span>
                        ) : row.provenance === "both" ? (
                          <span>
                            {row.type ? "confirmed by both sides" : "Confirmed by both sides"}
                          </span>
                        ) : (
                          <span>
                            {row.type ? "recorded by " : "Recorded by "}
                            <IdentityLink
                              {...identityOf(row.recorder)}
                              name={row.platformName ?? identityOf(row.recorder).name}
                              href={actorHref(row.recorder)}
                              avatar={false}
                            />
                          </span>
                        ))}
                      {row.transaction &&
                        (row.transaction.href ? (
                          <a
                            href={row.transaction.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ledger-tx"
                            title={`${row.network ?? "Transaction"} ${row.transaction.id}`}
                          >
                            {row.network ?? "Tx"}
                            <ExternalLink size={12} aria-hidden />
                            <span className="visually-hidden"> (opens in a new tab)</span>
                          </a>
                        ) : (
                          <span className="ledger-mono" title={row.transaction.id}>
                            {row.network ?? row.transaction.short}
                          </span>
                        ))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
    </div>
  );
}
