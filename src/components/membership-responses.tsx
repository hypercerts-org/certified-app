"use client";

// A member's answer to an organization's membership award: accepting shows
// the organization on their profile, declining (or hiding it later) keeps it
// off. Saved as a badge response in the member's own repository, so only
// they decide (badge-actions.ts, respondToBadge).

import { Button } from "@hypercerts-org/ui-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ROW_ACTION } from "@/lib/button-roles";
import * as badgeActions from "@/lib/hypercerts/badge-actions";

type Response = "accepted" | "rejected";

export function MembershipResponseButtons({
  repo,
  awardUri,
  badgeUri,
  organizationName,
  status,
}: {
  repo: string;
  awardUri: string;
  badgeUri: string;
  organizationName: string;
  status: "accepted" | "rejected" | "unanswered";
}) {
  const [acting, setActing] = useState<Response | null>(null);
  const [pending, startTransition] = useTransition();

  const respond = (response: Response) => {
    if (pending) return;
    setActing(response);
    startTransition(async () => {
      try {
        const result = await badgeActions
          .respondToBadge(repo, { awardUri, badgeUri, response })
          .catch(() => ({
            ok: false as const,
            message: "We couldn't confirm whether your answer was saved. Reload to check.",
          }));
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        toast(
          response === "accepted"
            ? `${organizationName} now shows on your profile`
            : `${organizationName} won't show on your profile`,
        );
      } finally {
        setActing(null);
      }
    });
  };

  const button = (response: Response, label: string) => (
    <Button
      {...ROW_ACTION}
      loading={pending && acting === response}
      disabled={pending}
      onClick={() => respond(response)}
    >
      {label}
    </Button>
  );

  if (status === "accepted") return button("rejected", "Hide from profile");
  if (status === "rejected") return button("accepted", "Show on profile");
  return (
    <>
      {button("accepted", "Accept")}
      {button("rejected", "Decline")}
    </>
  );
}
