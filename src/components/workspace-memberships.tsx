// Workspace → Overview, on your own workspace: the organizations that list you
// as a member publicly. Each published a membership badge award for you; it
// shows on your profile only once you accept it. Those awaiting your answer
// come first; nothing shows when no organization has published one.

import { Card, Heading, IdentityRow, Text } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { useId } from "react";
import { identityOf } from "@/components/actor";
import { MembershipResponseButtons } from "@/components/membership-responses";
import { membershipLine } from "@/components/profile-organizations";
import { nameOf } from "@/lib/format";
import { getMembershipAwards } from "@/lib/hypercerts/queries";
import { logError } from "@/lib/log";
import { actorHref } from "@/lib/routes";

const STATUS: Record<"accepted" | "rejected" | "unanswered", string> = {
  accepted: "On your profile",
  rejected: "Declined",
  unanswered: "Awaiting your answer",
};

/** Nothing when the read fails: the rest of the overview still shows. */
export async function WorkspaceMemberships({ did }: { did: string }) {
  try {
    return <MembershipList did={did} memberships={await getMembershipAwards(did)} />;
  } catch (err) {
    unstable_rethrow(err);
    logError("[workspace] membership awards failed", err, { did });
    return null;
  }
}

function MembershipList({
  did,
  memberships,
}: {
  did: string;
  memberships: Awaited<ReturnType<typeof getMembershipAwards>>;
}) {
  const titleId = useId();
  if (memberships.length === 0) return null;
  const awaiting = memberships.filter((m) => m.status === "unanswered").length;
  return (
    <section className="overview-section" aria-labelledby={titleId}>
      <div className="overview-section-head">
        <div className="section-heading">
          <Heading level={2} size="heading" id={titleId}>
            {awaiting > 0 ? "Confirm your memberships" : "Your public memberships"}
          </Heading>
          <Text tone="muted">
            {awaiting > 0
              ? "These organizations list you as a member. Accept to show them on your profile; decline and they won't show there."
              : "The organizations your profile shows. Hide one to take it off your profile."}
          </Text>
        </div>
      </div>
      <Card variant="panel" className="workspace-memberships">
        <ul className="overview-rows divided">
          {memberships.map((membership) => (
            <li key={membership.awardUri} className="overview-row-dated">
              <IdentityRow
                {...identityOf(membership.organization)}
                href={actorHref(membership.organization)}
                secondary={[membershipLine(membership), STATUS[membership.status]]
                  .filter(Boolean)
                  .join(" · ")}
              />
              <div className="settings-inline-actions">
                <MembershipResponseButtons
                  repo={did}
                  awardUri={membership.awardUri}
                  badgeUri={membership.badgeUri}
                  organizationName={nameOf(membership.organization)}
                  status={membership.status}
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
