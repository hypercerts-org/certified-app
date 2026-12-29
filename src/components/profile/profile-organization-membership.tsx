// Members-only organization indicators on a public organization profile:
// - OrganizationRoleIndicator: calm header role badge + workspace link for members.
// - OrganizationTeamCard: right-rail Team card listing owner, admins, and members.
// Both read per-viewer CGS memberships and must be rendered inside <Suspense>
// so the public profile shell stays cached. Non-members and signed-out visitors
// receive null with zero private data or group-member lookups.

import type { l } from "@atproto/lex";
import { Badge, Card, Heading, IdentityLink, Text } from "@hypercerts-org/ui-react";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { OrganizationWorkspaceSwitchLink } from "@/components/accounts/organization-workspace-switch";
import type { SwitchIdentity } from "@/components/accounts/switched-toast";
import { ChevronRight, Lock, Shield } from "@/components/icons";
import { getActorHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { getActingAs } from "@/server/auth/acting-as";
import { SessionUnavailableError } from "@/server/auth/dal";
import { getGroupMembers, getMemberships } from "@/server/groups/memberships";
import {
  getViewerMembership,
  type ViewerMembership,
  withActorCards,
} from "@/server/groups/organizations";
import { logError } from "@/server/telemetry/log";

/** Keep the right-rail Team card compact; larger rosters link to the full Members page. */
const MAX_RAIL_MEMBERS = 6;

const readViewerMembership = cache(async (did: Did): Promise<ViewerMembership | null> => {
  const memberships = await getMemberships().catch((err) => {
    unstable_rethrow(err);
    if (!(err instanceof SessionUnavailableError)) {
      logError("[profile] membership check failed", err, { did });
    }
    return null;
  });
  return getViewerMembership(memberships, did);
});

const readViewerContext = cache(async (did: Did) => {
  const [membership, actingAs] = await Promise.all([readViewerMembership(did), getActingAs()]);
  return membership ? { membership, actingAs } : null;
});

/** Shows the signed-in member's role in this organization in the profile header. */
export async function OrganizationRoleIndicator({
  organization,
}: {
  organization: SwitchIdentity;
}) {
  const viewerContext = await readViewerContext(organization.did);
  if (!viewerContext) return null;

  return (
    <div className="profile-org-role">
      <Badge variant="neutral" icon={<Shield size={12} aria-hidden />}>
        {viewerContext.membership.summary}
      </Badge>
      {viewerContext.actingAs !== organization.did && (
        <OrganizationWorkspaceSwitchLink
          organization={organization}
          href={getWorkspaceHref(organization.did)}
          actingAs={false}
          className="profile-org-workspace-link"
        >
          Open workspace
          <ChevronRight size={14} aria-hidden />
        </OrganizationWorkspaceSwitchLink>
      )}
    </div>
  );
}

/** Right-rail Team card listing an organization's owner, admins, and members (members only). */
export async function OrganizationTeamCard({ organization }: { organization: SwitchIdentity }) {
  const viewerContext = await readViewerContext(organization.did);
  if (!viewerContext) return null;

  const { did } = organization;
  const raw = await getGroupMembers(did);
  if (!raw || (Array.isArray(raw) && raw.length === 0)) return null;

  const isActingAs = viewerContext.actingAs === did;
  const membersHref = `${getWorkspaceHref(did)}/members`;
  const members = raw === "expired" ? null : await withActorCards(raw);
  const shown = members ? members.slice(0, MAX_RAIL_MEMBERS) : null;

  return (
    <Card variant="panel" className="overview-box rail-card">
      <div className="rail-card-heading">
        <Heading level={2} size="heading">
          Team
        </Heading>
        <span className="rail-card-privacy">
          <Lock size={12} aria-hidden />
          Visible to members
        </span>
      </div>
      {shown ? (
        <>
          <ul className="divided rail-team-list" aria-label="Organization team">
            {shown.map(({ actor, roleLabel }) => (
              <li key={actor.did} className="rail-team-row">
                <IdentityLink
                  {...toIdentityProps(actor)}
                  href={getActorHref(actor)}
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
            <OrganizationWorkspaceSwitchLink
              organization={organization}
              href={membersHref}
              actingAs={isActingAs}
              className="rail-card-more"
            >
              View all {members.length} members
              <ChevronRight size={14} aria-hidden />
            </OrganizationWorkspaceSwitchLink>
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
