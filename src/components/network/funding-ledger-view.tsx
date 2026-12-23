"use client";

// Funding receipts ledger for /funding:
// - Uses @hypercerts-org/ui-react's Table layered with .ledger styling (4 columns:
//   When, From, To + "for Project", Amount + provenance badge + ChevronRight)
// - Every row links directly via IntentLink to /{recorder}/receipt/{rkey}
// - Responsive stacked mobile row list at < 48rem (zero horizontal squeezing)
// - Shared by both the full Receipts tab and the LatestReceiptsStrip under other views.

import {
  Button,
  Heading,
  IdentityLink,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
} from "@hypercerts-org/ui-react";
import { identityOf } from "@/components/actor";
import { Empty } from "@/components/empty";
import { CheckCircle, ChevronRight, Funding } from "@/components/icons";
import { IntentLink } from "@/components/intent-link";
import { formatCount, formatCurrency, nameOf, shortPartyText } from "@/lib/format";
import { formatReceiptDate } from "@/lib/network/funding-timeline";
import {
  type DecodedFundingDataset,
  type DecodedReceipt,
  isVerifiedProvenance,
  PROVENANCE_LABELS,
} from "@/lib/network/funding-types";
import { actorHref, receiptHref } from "@/lib/routes";
import { isDid, isEvmAddress } from "@/lib/validate";

function provenanceLabel(r: DecodedReceipt, decoded: DecodedFundingDataset): string {
  if (r.provenance === "platform") {
    return decoded.platformLabelByDid.get(r.recorderDid) ?? "Verified platform";
  }
  if (r.provenance === "other") {
    const rec = decoded.actors[r.recorderIdx];
    return rec ? nameOf(rec) : PROVENANCE_LABELS.other;
  }
  return PROVENANCE_LABELS[r.provenance];
}

function PartyCell({
  kind,
  partyKey,
  actorIdx,
  decoded,
}: {
  kind: "anonymous" | "account" | "text";
  partyKey: string | null;
  actorIdx: number;
  decoded: DecodedFundingDataset;
}) {
  if (kind === "anonymous" || !partyKey) {
    return <span className="ledger-anonymous">Anonymous</span>;
  }
  if (kind === "account") {
    const actor = decoded.actors[actorIdx];
    if (actor) {
      const unresolvedDid = isDid(nameOf(actor));
      return (
        <IdentityLink
          {...identityOf(actor)}
          href={actorHref(actor)}
          className={unresolvedDid ? "ledger-account ledger-mono" : "ledger-account"}
        />
      );
    }
    return <span className="ledger-mono">{partyKey}</span>;
  }
  const short = shortPartyText(partyKey);
  return isEvmAddress(partyKey) ? (
    <span className="ledger-mono" title={partyKey}>
      {short}
    </span>
  ) : (
    <span dir="auto">{short}</span>
  );
}

function partyPlainText(
  kind: "anonymous" | "account" | "text",
  partyKey: string | null,
  actorIdx: number,
  decoded: DecodedFundingDataset,
): string {
  if (kind === "anonymous" || !partyKey) return "Anonymous";
  if (kind === "account") {
    const actor = decoded.actors[actorIdx];
    return actor ? nameOf(actor) : partyKey;
  }
  return shortPartyText(partyKey);
}

function describeReceipt(r: DecodedReceipt, decoded: DecodedFundingDataset, includeYear: boolean) {
  return {
    key: `${r.recorderDid}/${r.rkey}`,
    href: receiptHref({ recorderDid: r.recorderDid, rkey: r.rkey }),
    proj: r.projectIdx >= 0 ? decoded.projects[r.projectIdx] : undefined,
    dateLabel: formatReceiptDate(r.unixSec, includeYear),
    amountLabel: formatCurrency(r.value, r.currency),
    verified: isVerifiedProvenance(r.provenance),
    provText: provenanceLabel(r, decoded),
  };
}

function MobilePartyLabel({ text }: { text: string }) {
  if (isDid(text)) {
    return <span className="ledger-mono">{`${text.slice(0, 14)}…${text.slice(-4)}`}</span>;
  }
  if (isEvmAddress(text)) {
    return <span className="ledger-mono">{shortPartyText(text)}</span>;
  }
  return <>{text}</>;
}

export function FundingLedgerRows({
  receipts,
  decoded,
  caption,
  includeYear,
  totalCount,
  onLoadMore,
}: {
  receipts: readonly DecodedReceipt[];
  decoded: DecodedFundingDataset;
  caption: string;
  includeYear: boolean;
  totalCount?: number;
  onLoadMore?: () => void;
}) {
  if (receipts.length === 0) {
    return (
      <Empty
        icon={Funding}
        title="No funding receipts match these filters"
        description="Try expanding the time range, switching currency, or enabling more confirmation sources."
      />
    );
  }

  return (
    <div className="network-ledger-region">
      {/* Desktop table matching src/components/receipts.tsx */}
      <div className="network-funding-desktop-only">
        <Table caption={caption} className="ledger" containerClassName="ledger-scroll">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">When</TableHead>
              <TableHead scope="col">From</TableHead>
              <TableHead scope="col">To</TableHead>
              <TableHead scope="col" className="ledger-amount">
                Amount
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipts.map((r) => {
              const row = describeReceipt(r, decoded, includeYear);
              return (
                <TableRow key={row.key}>
                  <TableCell className="ledger-when">
                    <IntentLink href={row.href} className="ledger-when-link">
                      {row.dateLabel}
                    </IntentLink>
                  </TableCell>
                  <TableCell>
                    <PartyCell
                      kind={r.fromKind}
                      partyKey={r.fromKey}
                      actorIdx={r.fromActorIdx}
                      decoded={decoded}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="ledger-party">
                      <PartyCell
                        kind={r.toKind}
                        partyKey={r.toKey}
                        actorIdx={r.toActorIdx}
                        decoded={decoded}
                      />
                      {row.proj && (
                        <span className="ledger-for">
                          for{" "}
                          {row.proj.href !== "#" ? (
                            <IntentLink href={row.proj.href} dir="auto">
                              {row.proj.title}
                            </IntentLink>
                          ) : (
                            <span dir="auto">{row.proj.title}</span>
                          )}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="ledger-amount">
                    <IntentLink
                      href={row.href}
                      className="ledger-value ledger-receipt-link"
                      aria-label={`${row.amountLabel} receipt, ${row.provText}, ${row.dateLabel}`}
                    >
                      <span>{row.amountLabel}</span>
                      <ChevronRight size={14} className="ledger-receipt-chevron" aria-hidden />
                    </IntentLink>
                    <span className="ledger-detail">
                      <span
                        className="network-provenance-meta"
                        data-verified={row.verified || undefined}
                      >
                        {row.verified && <CheckCircle size={12} aria-hidden />}
                        <span>{row.provText}</span>
                      </span>
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Mobile stacked receipt cards (< 48rem) */}
      <ul className="network-funding-phone-only network-receipt-cards" aria-label={caption}>
        {receipts.map((r) => {
          const row = describeReceipt(r, decoded, includeYear);
          const fromText = partyPlainText(r.fromKind, r.fromKey, r.fromActorIdx, decoded);
          const toText = partyPlainText(r.toKind, r.toKey, r.toActorIdx, decoded);

          return (
            <li key={row.key} className="network-receipt-card">
              <IntentLink href={row.href} className="network-receipt-card-link">
                <div className="network-receipt-card-top">
                  <span className="network-receipt-card-amount">{row.amountLabel}</span>
                  <span className="network-receipt-card-date">{row.dateLabel}</span>
                </div>
                <div className="network-receipt-card-target">
                  {row.proj ? row.proj.title : <MobilePartyLabel text={toText} />}
                </div>
                <div className="network-receipt-card-meta">
                  <span className="network-receipt-card-parties">
                    <MobilePartyLabel text={fromText} /> → <MobilePartyLabel text={toText} />
                  </span>
                  <span
                    className="network-provenance-meta"
                    data-verified={row.verified || undefined}
                  >
                    {row.verified && <CheckCircle size={12} aria-hidden />}
                    <span>{row.provText}</span>
                  </span>
                </div>
              </IntentLink>
            </li>
          );
        })}
      </ul>

      {totalCount !== undefined && receipts.length < totalCount && onLoadMore && (
        <div className="network-ledger-foot">
          <Text size="body-sm" tone="muted">
            Showing {formatCount(receipts.length)} of {formatCount(totalCount)} receipts
          </Text>
          <Button size="sm" variant="secondary" onClick={onLoadMore}>
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}

export function LatestReceiptsStrip({
  receipts,
  decoded,
  includeYear,
  onViewAll,
}: {
  receipts: readonly DecodedReceipt[];
  decoded: DecodedFundingDataset;
  includeYear: boolean;
  onViewAll: () => void;
}) {
  if (receipts.length === 0) return null;
  const latest = receipts.slice(0, 6);
  return (
    <section className="network-latest-section" aria-labelledby="funding-latest-heading">
      <div className="network-latest-head">
        <Heading id="funding-latest-heading" level={2} size="heading">
          Latest receipts
        </Heading>
        <Button size="sm" variant="ghost" onClick={onViewAll}>
          All receipts
          <ChevronRight size={14} aria-hidden />
        </Button>
      </div>
      <FundingLedgerRows
        receipts={latest}
        decoded={decoded}
        caption="Latest funding receipts"
        includeYear={includeYear}
      />
    </section>
  );
}
