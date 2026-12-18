// Members-only organization indicators on a public organization profile:
// - OrgRoleIndicator: calm header role badge + workspace link for members.
// - OrgTeamCard: right-rail Team card listing owner, admins, and members.
// Both read per-viewer CGS memberships and must be rendered inside <Suspense>
// so the public profile shell stays cached. Non-members and signed-out visitors
// receive null with zero private data or group-member lookups.

import type { l } from "@atproto/lex";
import { Badge, Card, Heading, IdentityLink, Text } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { identityOf } from "@/components/actor";
import { ChevronRight, Lock, Shield } from "@/components/icons";
import { OrgWorkspaceSwitchLink } from "@/components/org-workspace-switch";
import { getActingAs } from "@/lib/acting-as";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { logError } from "@/lib/log";
import { getGroupMembers, getMemberships } from "@/lib/memberships";
import {
  hydrateGroupMembers,
  type ViewerOrgMembership,
  viewerOrgMembership,
} from "@/lib/organizations";
import { actorHref, workspaceHref } from "@/lib/routes";

/** Keep the right-rail Team card compact; larger rosters link to the full Members page. */
const MAX_RAIL_MEMBERS = 6;

const readViewerMembership = cache(async (did: string): Promise<ViewerOrgMembership | null> => {
  const memberships = await getMemberships().catch((err) => {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[profile] membership check failed", err, { did });
    }
    return null;
  });
  return viewerOrgMembership(memberships, did);
});

/** Shows the signed-in member's role in this organization in the profile header. */
export async function OrgRoleIndicator({ did, name }: { did: string; name: string }) {
  const [membership, actingAs] = await Promise.all([readViewerMembership(did), getActingAs()]);
  if (!membership) return null;

  return (
    <div className="profile-org-role">
      <Badge variant="neutral" icon={<Shield size={12} aria-hidden />}>
        {membership.summary}
      </Badge>
      {actingAs !== did && (
        <OrgWorkspaceSwitchLink
          did={did}
          name={name}
          href={workspaceHref(did)}
          actingAs={false}
          className="profile-org-workspace-link"
        >
          Open workspace
          <ChevronRight size={14} aria-hidden />
        </OrgWorkspaceSwitchLink>
      )}
    </div>
  );
}

/** Right-rail Team card listing an organization's owner, admins, and members (members only). */
export async function OrgTeamCard({ did, name }: { did: string; name: string }) {
  const [membership, actingAs] = await Promise.all([readViewerMembership(did), getActingAs()]);
  if (!membership) return null;

  const raw = await getGroupMembers(did as l.DidString);
  if (!raw || (Array.isArray(raw) && raw.length === 0)) return null;

  const isActingAs = actingAs === did;
  const membersHref = `${workspaceHref(did)}/members`;
  const members = raw === "expired" ? null : await hydrateGroupMembers(raw);
  const shown = members ? members.slice(0, MAX_RAIL_MEMBERS) : null;

  return (
    <Card variant="panel" className="overview-box rail-card">
      <div className="rail-card-head">
        <div className="rail-card-heading">
          <Heading level={2} size="heading">
            Team
          </Heading>
          <span className="rail-card-privacy">
            <Lock size={12} aria-hidden />
            Visible to members
          </span>
        </div>
        {membership.manages && (
          <OrgWorkspaceSwitchLink
            did={did}
            name={name}
            href={membersHref}
            actingAs={isActingAs}
            className="rail-card-action"
          >
            Manage
            <ChevronRight size={14} aria-hidden />
          </OrgWorkspaceSwitchLink>
        )}
      </div>
      {shown ? (
        <>
          <ul className="divided rail-team-list" aria-label="Organization team">
            {shown.map(({ actor, roleLabel }) => (
              <li key={actor.did} className="rail-team-row">
                <IdentityLink
                  {...identityOf(actor)}
                  href={actorHref(actor)}
                  avatar="sm"
                  className="rail-team-member"
                />
                <Badge variant="neutral" className="rail-team-role">
                  {roleLabel}
                </Badge>
              </li>
            ))}
          </ul>
          {members && members.length > MAX_RAIL_MEMBERS && (
            <OrgWorkspaceSwitchLink
              did={did}
              name={name}
              href={membersHref}
              actingAs={isActingAs}
              className="rail-card-more"
            >
              View all {members.length} members
              <ChevronRight size={14} aria-hidden />
            </OrgWorkspaceSwitchLink>
          )}
        </>
      ) : (
        <Text size="body-sm" tone="muted">
          Sign in again to see this organization&apos;s members.
        </Text>
      )}
    </Card>
  );
}
