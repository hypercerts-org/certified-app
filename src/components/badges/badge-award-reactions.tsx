"use client";

// For a badge's issuer: how many recipients accepted, rejected or haven't
// answered, and who.

import { IdentityLink } from "@hypercerts-org/ui-react";
import { ChevronDown, ExternalLink } from "@hypercerts-org/ui-react/icons";
import { useId, useState } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { IntentLink } from "@/components/ui/intent-link";
import { formatCount } from "@/lib/format";
import { getActorHref } from "@/lib/navigation/routes";
import { stripTrailingSlashes } from "@/lib/safe-url";
import type { AwardedBadge } from "@/server/hypercerts/queries";

type ReactionStatus = "unanswered" | "accepted" | "rejected";

const BUCKETS: readonly {
  status: ReactionStatus;
  label: string;
  empty: string;
}[] = [
  { status: "unanswered", label: "Awaiting response", empty: "No awards awaiting a response." },
  { status: "accepted", label: "Accepted", empty: "No accepted awards yet." },
  { status: "rejected", label: "Rejected", empty: "No rejected awards." },
];

/**
 * Three toggle buttons below a badge (Awaiting response, Accepted, Rejected).
 * Clicking one opens a dropdown panel listing the recipients with that reaction
 * so the issuer can inspect each status without losing the Award action.
 */
export function BadgeAwardReactions({ awards }: { awards: AwardedBadge[] }) {
  const [open, setOpen] = useState<ReactionStatus | null>(null);
  const panelId = useId();

  const grouped: Record<ReactionStatus, AwardedBadge[]> = {
    unanswered: [],
    accepted: [],
    rejected: [],
  };
  for (const award of awards) {
    grouped[award.status].push(award);
  }

  const activeBucket = open ? BUCKETS.find((bucket) => bucket.status === open) : null;
  const activeAwards = open ? grouped[open] : [];

  return (
    <div className="badge-reactions">
      <div className="badge-reaction-bar">
        {BUCKETS.map(({ status, label }) => {
          const count = grouped[status].length;
          const isOpen = open === status;
          return (
            <button
              key={status}
              type="button"
              className="badge-reaction-trigger"
              aria-expanded={isOpen}
              aria-controls={isOpen ? panelId : undefined}
              data-open={isOpen || undefined}
              data-empty={count === 0 || undefined}
              onClick={() => setOpen((current) => (current === status ? null : status))}
            >
              <span>{label}</span>
              <span className="badge-reaction-count">{formatCount(count)}</span>
              <ChevronDown size={14} className="badge-reaction-chevron" aria-hidden />
            </button>
          );
        })}
      </div>

      {activeBucket && (
        <div id={panelId} className="badge-reaction-panel">
          {activeAwards.length === 0 ? (
            <p className="badge-reaction-empty">{activeBucket.empty}</p>
          ) : (
            <ul className="badge-reaction-list divided">
              {activeAwards.map((award) => (
                <li
                  key={award.uri}
                  className="badge-reaction-item"
                  data-expired={award.expired || undefined}
                >
                  <div className="badge-reaction-head">
                    {award.recipient.kind === "account" ? (
                      <IdentityLink
                        {...toIdentityProps(award.recipient.actor)}
                        href={getActorHref(award.recipient.actor)}
                      />
                    ) : (
                      <IntentLink
                        href={award.recipient.href}
                        className="badge-reaction-record"
                        dir="auto"
                      >
                        {award.recipient.title}
                      </IntentLink>
                    )}
                    <span className="badge-reaction-meta">
                      {award.awardedLabel}
                      {award.validUntilLabel &&
                        (award.expired
                          ? `${award.awardedLabel ? " · " : ""}Expired ${award.validUntilLabel}`
                          : `${award.awardedLabel ? " · " : ""}Valid until ${award.validUntilLabel}`)}
                    </span>
                  </div>
                  {award.note && (
                    <p className="badge-reaction-note" dir="auto">
                      {award.note}
                    </p>
                  )}
                  {award.url && (
                    <a
                      href={award.url}
                      target="_blank"
                      rel="ugc nofollow noopener noreferrer"
                      className="badge-link"
                    >
                      {stripTrailingSlashes(award.url.replace(/^https?:\/\/(www\.)?/i, ""))}
                      <ExternalLink size={14} aria-hidden />
                      <span className="visually-hidden"> (opens in a new tab)</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
