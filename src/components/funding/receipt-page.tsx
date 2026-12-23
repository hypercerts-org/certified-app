// A funding receipt's own page, under the account that recorded it
// (/{recorder}/receipt/{rkey}): amount, kind, date and recorder across the
// top, then two columns. On the left: who sent it, who received it, what
// project or activity it supported, and any notes. On the right: provenance,
// payment details, and permanent record identifiers (ReceiptRail).

import {
  Avatar,
  Card,
  CopyableId,
  Eyebrow,
  Heading,
  IdentityLink,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { cache } from "react";
import { avatarOf, identityOf } from "@/components/accounts/actor";
import { ReceiptRail } from "@/components/funding/receipt-rail";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  ExternalLink,
  Funding,
  Projects,
} from "@/components/icons";
import { ShareButton } from "@/components/profile/profile-actions";
import { ProfileRailSkeleton } from "@/components/profile/profile-rail";
import { BackLink } from "@/components/ui/back-link";
import { IntentLink } from "@/components/ui/intent-link";
import { PageTitle } from "@/components/ui/page-title";
import { nameOf } from "@/lib/format";
import { actorHref, actorSegment } from "@/lib/navigation/routes";
import { isEvmAddress } from "@/lib/records/validate";
import type { ReceiptDetail } from "@/server/hypercerts/queries";
import { type ActorCard, type ReceiptParty, toWalletTarget } from "@/server/hypercerts/views";
import { findReceipt } from "@/server/routing/record-params";
import { trimMetaDescription } from "@/server/seo/metadata";

export type ReceiptParams = Promise<{ actor: string; rkey: string }>;

/** The receipt at these params, or a 404. Shared by metadata and the page. */
export const receiptFrom = cache(
  async (params: ReceiptParams) => (await findReceipt(await params)) ?? notFound(),
);

/** Canonical path for a receipt, using the recorder's handle when known. */
export function receiptCanonicalPath(receipt: ReceiptDetail): string {
  const slug = receipt.recorder.handle ?? receipt.recorder.did;
  return `/${actorSegment(slug)}/receipt/${receipt.rkey}`;
}

/** Human-readable page title for metadata and sharing. */
export function receiptPageTitle(receipt: ReceiptDetail): string {
  const kind = receipt.type ? receipt.type.toLowerCase() : "contribution";
  const recipient = receipt.toActor
    ? nameOf(receipt.toActor)
    : receipt.to.kind === "text"
      ? receipt.to.value
      : null;
  if (receipt.amount && recipient) return `${receipt.amount} ${kind} to ${recipient}`;
  if (receipt.amount) return `Funding receipt — ${receipt.amount}`;
  if (recipient) return `Funding receipt to ${recipient}`;
  return "Funding receipt";
}

/** Meta description: notes when present, else a plain-language summary. */
export function receiptPageDescription(receipt: ReceiptDetail): string {
  const recorder = receipt.platformName ?? nameOf(receipt.recorder);
  const parts: string[] = [
    receipt.amount
      ? `${receipt.amount} ${receipt.type?.toLowerCase() ?? "funding contribution"}`
      : "Funding receipt",
  ];
  if (receipt.fromActor) parts.push(`from ${nameOf(receipt.fromActor)}`);
  else if (receipt.from.kind === "anonymous") parts.push("from an anonymous supporter");
  if (receipt.toActor) parts.push(`to ${nameOf(receipt.toActor)}`);
  if (receipt.forTitle) parts.push(`for ${receipt.forTitle}`);
  if (receipt.date) parts.push(`on ${receipt.date}`);
  return trimMetaDescription(
    receipt.notes,
    `${parts.join(" ")}, recorded by ${recorder} on Certified.`,
  );
}

function ReceiptPartyCell({
  party,
  actor,
  network,
  label,
}: {
  party: ReceiptParty;
  actor: ActorCard | null;
  network: string | null;
  label: string;
}) {
  if (actor) {
    return (
      <IntentLink href={actorHref(actor)} className="receipt-party-link">
        <Avatar {...avatarOf(actor)} size="md" />
        <span className="receipt-party-name" dir="auto">
          {nameOf(actor)}
        </span>
      </IntentLink>
    );
  }
  if (party.kind === "anonymous") {
    return (
      <Text as="span" tone="muted" className="receipt-anonymous">
        Anonymous
      </Text>
    );
  }
  if (party.kind === "text") {
    if (isEvmAddress(party.value)) {
      const target = toWalletTarget(party.value, network);
      return (
        <div className="receipt-wallet">
          <CopyableId value={party.value} label={`${label} wallet address`} wrap />
          {target.kind === "wallet" && target.href && (
            <a
              href={target.href}
              target="_blank"
              rel="noopener noreferrer"
              className="receipt-external-link"
            >
              View address
              <ExternalLink size={13} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      );
    }
    return (
      <Text as="span" className="receipt-party-text" dir="auto">
        {party.value}
      </Text>
    );
  }
  return <CopyableId value={party.did} label={`${label} DID`} wrap />;
}

/** The full funding receipt page: header across the top, transfer + notes on the left, rail on the right. */
export async function ReceiptPage({ params }: { params: ReceiptParams }) {
  const { receipt } = await receiptFrom(params);
  const canonicalPath = receiptCanonicalPath(receipt);
  const title = receiptPageTitle(receipt);
  const recorderIdentity = identityOf(receipt.recorder);
  const recorderName = receipt.platformName ?? recorderIdentity.name;
  const fallbackActor = receipt.toActor ?? receipt.fromActor ?? receipt.recorder;
  const fallbackHref = `${actorHref(fallbackActor)}/funding`;
  const showVia = Boolean(receipt.viaActor || receipt.viaText);
  const whenIso = receipt.occurredAtIso ?? receipt.createdAtIso ?? undefined;

  return (
    <>
      <BackLink fallbackHref={fallbackHref} />
      <header className="receipt-head">
        <div className="activity-head-top">
          <div className="stack">
            <div className="receipt-eyebrow-row">
              <span className="provenance-tag receipt-kind-tag">
                <Funding size={13} aria-hidden />
                {receipt.type ?? "Funding receipt"}
              </span>
              {receipt.date && (
                <time
                  dateTime={whenIso}
                  title={receipt.stampFull ?? undefined}
                  className="receipt-date"
                >
                  {receipt.date}
                </time>
              )}
            </div>
            <PageTitle className="receipt-tabular">{receipt.amount ?? "Funding receipt"}</PageTitle>
            <div className="project-meta">
              <Text as="span" size="body-sm" tone="muted" className="byline">
                Recorded by{" "}
                <IdentityLink
                  {...recorderIdentity}
                  name={recorderName}
                  href={actorHref(receipt.recorder)}
                />
              </Text>
              {receipt.provenance === "both" && (
                <Text as="span" size="body-sm" tone="muted">
                  Confirmed by both sides
                </Text>
              )}
            </div>
          </div>
          <div className="record-head-actions">
            <ShareButton path={canonicalPath} title={title} what="Receipt link" />
          </div>
        </div>
      </header>

      <div className="page-columns">
        <div className="page-main">
          <Card variant="panel" className="overview-box receipt-transfer-card">
            <div className="receipt-transfer">
              <div className="receipt-party-block">
                <Eyebrow as="span">From</Eyebrow>
                <ReceiptPartyCell
                  party={receipt.from}
                  actor={receipt.fromActor}
                  network={receipt.rawNetwork}
                  label="Sender"
                />
              </div>
              <div className="receipt-transfer-arrow" aria-hidden="true">
                <ArrowRight size={16} />
              </div>
              <div className="receipt-party-block">
                <Eyebrow as="span">To</Eyebrow>
                <ReceiptPartyCell
                  party={receipt.to}
                  actor={receipt.toActor}
                  network={receipt.rawNetwork}
                  label="Recipient"
                />
              </div>
            </div>

            {receipt.forHref && receipt.forTitle && (
              <div className="receipt-sub-section">
                <Eyebrow as="span">For</Eyebrow>
                <IntentLink href={receipt.forHref} className="receipt-for-link">
                  <span className="receipt-for-icon" aria-hidden="true">
                    {receipt.forHref.includes("/project/") ? (
                      <Projects size={16} />
                    ) : (
                      <Activity size={16} />
                    )}
                  </span>
                  <span className="receipt-for-title" dir="auto">
                    {receipt.forTitle}
                  </span>
                  <ChevronRight size={15} className="receipt-for-chevron" aria-hidden />
                </IntentLink>
              </div>
            )}

            {showVia && (
              <div className="receipt-sub-section">
                <Eyebrow as="span">Facilitated via</Eyebrow>
                {receipt.viaActor ? (
                  <IdentityLink
                    {...identityOf(receipt.viaActor)}
                    href={actorHref(receipt.viaActor)}
                  />
                ) : (
                  <Text as="span" size="body-sm" dir="auto">
                    {receipt.viaText}
                  </Text>
                )}
              </div>
            )}
          </Card>

          {receipt.notes && (
            <Card variant="panel" className="overview-box rail-card">
              <Heading level={2} size="heading">
                Notes
              </Heading>
              <Text relaxed className="measure prewrap" dir="auto">
                {receipt.notes}
              </Text>
            </Card>
          )}
        </div>

        <ReceiptRail receipt={receipt} />
      </div>
    </>
  );
}

function ReceiptPartySkeleton() {
  return (
    <div className="receipt-party-block">
      <Skeleton variant="line" className="skeleton-meta" />
      <div className="receipt-party-link">
        <Skeleton variant="circle" className="receipt-skeleton-avatar" />
        <Skeleton variant="line" className="skeleton-lead" />
      </div>
    </div>
  );
}

/** Loading skeleton matching the funding receipt page's exact layout. */
export function ReceiptPageSkeleton() {
  return (
    <>
      <Skeleton variant="line" className="receipt-skeleton-back" aria-hidden />
      <div className="receipt-head" aria-hidden>
        <div className="stack">
          <Skeleton variant="line" className="skeleton-meta" />
          <Skeleton variant="line" className="skeleton-name" />
          <Skeleton variant="line" className="skeleton-meta" />
        </div>
      </div>
      <div className="page-columns" aria-hidden>
        <div className="page-main">
          <Card variant="panel" className="overview-box receipt-transfer-card">
            <div className="receipt-transfer">
              <ReceiptPartySkeleton />
              <div className="receipt-transfer-arrow" aria-hidden="true" />
              <ReceiptPartySkeleton />
            </div>
          </Card>
        </div>
        <aside className="page-rail">
          <ProfileRailSkeleton />
        </aside>
      </div>
    </>
  );
}
