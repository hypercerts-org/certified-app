// Right rail of a funding receipt page: verification/provenance, payment
// details (rail, network, transaction, net amount), and permanent record IDs.

import { Card, CopyableId, Heading, IdentityLink, Text } from "@hypercerts-org/ui-react";
import { CheckCircle, ChevronRight, ExternalLink, Info } from "@hypercerts-org/ui-react/icons";
import { toIdentityProps } from "@/components/accounts/actor";
import { IntentLink } from "@/components/ui/intent-link";
import { getActorName } from "@/lib/format";
import { getActorHref, getReceiptHref } from "@/lib/navigation/routes";
import type { ReceiptDetail } from "@/server/hypercerts/queries";
import type { FundingProvenance } from "@/server/hypercerts/views";

type ProvenanceCopy = {
  verified: boolean;
  label: string;
  detail: string;
};

function getProvenanceSummary(receipt: ReceiptDetail): ProvenanceCopy {
  const recorderName = receipt.platformName ?? getActorName(receipt.recorder);
  const senderDetail =
    receipt.confirmationStatus === "unavailable"
      ? "Published by the sender. We couldn't check whether the recipient published a matching confirmation right now."
      : receipt.confirmationStatus === "capped"
        ? "Published by the sender. We couldn't check the full history for a matching confirmation from the recipient."
        : "Published by the sender without a matching confirmation from the recipient or a partner platform.";
  const recipientDetail =
    receipt.confirmationStatus === "unavailable"
      ? "Self-reported by the recipient. We couldn't check whether the sender published a matching confirmation right now."
      : receipt.confirmationStatus === "capped"
        ? "Self-reported by the recipient. We couldn't check the full history for a matching confirmation from the sender."
        : "Self-reported by the recipient without a matching confirmation from the sender or a partner platform.";
  const map: Record<FundingProvenance, ProvenanceCopy> = {
    platform: {
      verified: true,
      label: `Recorded by ${recorderName}`,
      detail:
        "Published by a partner funding platform that processes or tracks contributions. A receipt is a public record, not proof of payment.",
    },
    both: {
      verified: true,
      label: "Confirmed by both sides",
      detail:
        "Both the sender and recipient published matching receipts for this contribution. A receipt is a public record, not proof of payment.",
    },
    sender: {
      verified: false,
      label: "Recorded by sender",
      detail: senderDetail,
    },
    recipient: {
      verified: false,
      label: "Recorded by recipient only",
      detail: recipientDetail,
    },
    other: {
      verified: false,
      label: "Recorded by third party",
      detail:
        "Published by an account other than the sender, recipient, or a curated partner platform.",
    },
  };
  return map[receipt.provenance];
}

export function ReceiptRail({ receipt }: { receipt: ReceiptDetail }) {
  const recorderIdentity = toIdentityProps(receipt.recorder);
  const recorderName = receipt.platformName ?? recorderIdentity.name;
  const provenance = getProvenanceSummary(receipt);
  const whenIso = receipt.occurredAt ?? receipt.createdAt ?? undefined;
  const hasPaymentDetails = Boolean(
    receipt.paymentRail || receipt.network || receipt.transaction || receipt.netAmount,
  );
  const showRecordedSeparately = Boolean(
    receipt.createdLabel && receipt.createdLabel !== receipt.dateTimeLabel,
  );
  const displayDate = receipt.dateTimeLabel ?? receipt.dateLabel;

  return (
    <aside className="page-rail" aria-label="About this funding receipt">
      <Card variant="panel" className="overview-box rail-card">
        <Heading level={2} size="heading">
          Verification
        </Heading>
        <div className="receipt-provenance" data-verified={provenance.verified || undefined}>
          <span className="receipt-provenance-icon" aria-hidden="true">
            {provenance.verified ? <CheckCircle size={16} /> : <Info size={16} />}
          </span>
          <span className="receipt-provenance-label">{provenance.label}</span>
        </div>
        <Text size="body-sm" tone="muted">
          {provenance.detail}
        </Text>
        {receipt.counterpartyUri && (
          <IntentLink
            href={getReceiptHref(receipt.counterpartyUri)}
            className="receipt-counterparty-link"
          >
            View matching counterparty receipt
            <ChevronRight size={14} aria-hidden />
          </IntentLink>
        )}
        {receipt.provenance !== "platform" && (
          <dl className="facts">
            <div className="fact">
              <dt>Recorded by</dt>
              <dd>
                <IdentityLink
                  {...recorderIdentity}
                  name={recorderName}
                  href={getActorHref(receipt.recorder)}
                />
              </dd>
            </div>
          </dl>
        )}
      </Card>

      {hasPaymentDetails && (
        <Card variant="panel" className="overview-box rail-card">
          <Heading level={2} size="heading">
            Payment details
          </Heading>
          <dl className="facts">
            {receipt.netAmount && (
              <div className="fact">
                <dt>Net received</dt>
                <dd className="receipt-tabular">{receipt.netAmount}</dd>
              </div>
            )}
            {displayDate && (
              <div className="fact">
                <dt>Date</dt>
                <dd className="receipt-tabular">
                  <time dateTime={whenIso}>{displayDate}</time>
                </dd>
              </div>
            )}
            {receipt.paymentRail && (
              <div className="fact">
                <dt>Payment rail</dt>
                <dd>{receipt.paymentRail}</dd>
              </div>
            )}
            {receipt.network && (
              <div className="fact">
                <dt>Network</dt>
                <dd>{receipt.network}</dd>
              </div>
            )}
            {receipt.transaction && (
              <div className="fact">
                <dt>Transaction</dt>
                <dd className="receipt-tx-cell">
                  <CopyableId value={receipt.transaction.id} label="Transaction ID" wrap />
                  {receipt.transaction.href && (
                    <a
                      href={receipt.transaction.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="receipt-external-link"
                    >
                      View on {receipt.network ?? "explorer"}
                      <ExternalLink size={13} aria-hidden />
                      <span className="visually-hidden"> (opens in a new tab)</span>
                    </a>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </Card>
      )}

      <Card variant="panel" className="overview-box rail-card">
        <Heading level={2} size="heading">
          Receipt record
        </Heading>
        <dl className="facts">
          {!hasPaymentDetails && displayDate && (
            <div className="fact">
              <dt>Date</dt>
              <dd className="receipt-tabular">
                <time dateTime={whenIso}>{displayDate}</time>
              </dd>
            </div>
          )}
          {showRecordedSeparately && receipt.createdLabel && (
            <div className="fact">
              <dt>Recorded</dt>
              <dd className="receipt-tabular">
                <time dateTime={receipt.createdAt ?? undefined}>{receipt.createdLabel}</time>
              </dd>
            </div>
          )}
          {receipt.forUri && !receipt.forHref && (
            <div className="fact">
              <dt>For</dt>
              <dd>
                <CopyableId value={receipt.forUri} label="Funded record ID" wrap />
              </dd>
            </div>
          )}
          <div className="fact">
            <dt>Permanent ID</dt>
            <dd>
              <CopyableId value={receipt.uri} label="Permanent ID" wrap />
            </dd>
          </div>
          {receipt.cid && (
            <div className="fact">
              <dt>Content ID</dt>
              <dd>
                <CopyableId value={receipt.cid} label="Content ID" wrap />
              </dd>
            </div>
          )}
        </dl>
      </Card>
    </aside>
  );
}
