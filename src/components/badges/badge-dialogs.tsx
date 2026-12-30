"use client";

// Workspace → Badges interactive controls: accepting/rejecting received badges
// and awarding one of the account's badges to an account or record. Badge
// creation lives on its own page (`badge-form.tsx`).

import { Button } from "@hypercerts-org/ui-react";
import { Badge, Check, X } from "@hypercerts-org/ui-react/icons";
import dynamic from "next/dynamic";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import * as badgeActions from "@/actions/badge";
import { useFormDialog } from "@/components/forms/use-form-dialog";
import { ROW_ACTION } from "@/components/ui/button-roles";
import type { AtUri, Did } from "@/lib/records/identifiers";

const AwardBadgeForm = dynamic(() => import("./award-badge-form").then((m) => m.AwardBadgeForm), {
  ssr: false,
});

/** Accept / Reject buttons and clear state indicator on a received badge row. */
export function BadgeResponseButtons({
  repo,
  awardUri,
  badgeUri,
  kind,
}: {
  repo: Did;
  awardUri: AtUri;
  badgeUri: AtUri;
  kind: "awaiting" | "accepted" | "rejected";
}) {
  const [acting, setActing] = useState<"accepted" | "rejected" | null>(null);
  const [pending, startTransition] = useTransition();

  const respond = (response: "accepted" | "rejected") => {
    if (pending) return;
    setActing(response);
    startTransition(async () => {
      try {
        const result = await badgeActions
          .respondToBadge(repo, { awardUri, badgeUri, response })
          .catch(() => ({
            ok: false as const,
            message: "We couldn't confirm whether your response was saved. Reload to check.",
          }));
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        toast(
          response === "accepted"
            ? "Badge accepted. Shown on your profile."
            : "Badge rejected. Hidden from your profile.",
        );
      } finally {
        setActing(null);
      }
    });
  };

  if (kind === "awaiting") {
    return (
      <>
        <Button
          variant="primary"
          size="sm"
          loading={pending && acting === "accepted"}
          disabled={pending}
          onClick={() => respond("accepted")}
        >
          <Check size={14} aria-hidden />
          Accept
        </Button>
        <Button
          {...ROW_ACTION}
          loading={pending && acting === "rejected"}
          disabled={pending}
          onClick={() => respond("rejected")}
        >
          Reject
        </Button>
      </>
    );
  }

  if (kind === "accepted") {
    return (
      <div className="badge-response-resolved">
        <span className="badge-response-state" data-status="accepted">
          <Check size={13} strokeWidth={2.5} aria-hidden />
          Accepted
        </span>
        <Button
          variant="secondary"
          size="sm"
          loading={pending && acting === "rejected"}
          disabled={pending}
          onClick={() => respond("rejected")}
        >
          Reject
        </Button>
      </div>
    );
  }

  return (
    <div className="badge-response-resolved">
      <span className="badge-response-state" data-status="rejected">
        <X size={13} strokeWidth={2.5} aria-hidden />
        Rejected
      </span>
      <Button
        variant="secondary"
        size="sm"
        loading={pending && acting === "accepted"}
        disabled={pending}
        onClick={() => respond("accepted")}
      >
        Accept
      </Button>
    </div>
  );
}

/** "Award": the form loads when it is opened. */
export function AwardBadgeDialog(badge: { repo: Did; definitionUri: AtUri; badgeTitle: string }) {
  const { opened, show, dialog } = useFormDialog();
  return (
    <>
      <Button {...ROW_ACTION} onClick={show}>
        <Badge size={16} aria-hidden />
        Award
      </Button>
      {opened && <AwardBadgeForm {...badge} {...dialog} />}
    </>
  );
}
