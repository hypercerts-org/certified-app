"use client";

// The organizations you belong to, with their members and a switch into each.

import {
  Avatar,
  AvatarStack,
  Badge,
  Button,
  ExpandableText,
  Heading,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { ChevronDown, Users } from "@hypercerts-org/ui-react/icons";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toAvatarProps } from "@/components/accounts/actor";
import { getSkeletonKeys } from "@/components/records/cards";
import { IntentLink } from "@/components/ui/intent-link";
import { useActAs } from "@/hooks/use-act-as";
import { getActorName, getPluralForm } from "@/lib/format";
import { getActorHref, getWorkspaceHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import type { GroupMemberRow, Organization } from "@/server/groups/organizations";

export type WorkspaceGroupEntry = {
  group: Organization;
  members: GroupMemberRow[] | null;
};

function formatMemberCount(count: number | null): string {
  if (count === null) return "Members";
  return `${count} ${getPluralForm(count, "member", "members")}`;
}

function useOpenWorkspace(did: Did, name: string) {
  const router = useRouter();
  const actAs = useActAs();
  const [opening, setOpening] = useState(false);

  const openWorkspace = async () => {
    if (opening) return;
    setOpening(true);
    const switched = await actAs(did, name);
    setOpening(false);
    if (switched) router.push(getWorkspaceHref(did));
  };

  return { opening, openWorkspace };
}

function GroupCard({ entry }: { entry: WorkspaceGroupEntry }) {
  const { group, members } = entry;
  const [membersOpen, setMembersOpen] = useState(false);
  const groupName = getActorName(group);
  const { opening, openWorkspace } = useOpenWorkspace(group.did, groupName);
  const profileHref = getActorHref(group);
  const memberCount = members?.length ?? null;
  const description = group.description?.trim() || null;

  return (
    <li className="workspace-group-card">
      <div className="workspace-group-card-body">
        <div className="workspace-group-card-head">
          <IntentLink href={profileHref} className="workspace-group-card-identity">
            <Avatar {...toAvatarProps(group)} size="md" />
            <div className="workspace-group-card-titles">
              <Heading level={2} size="heading" className="workspace-group-card-name" dir="auto">
                {groupName}
              </Heading>
              {group.handle && (
                <Text as="span" size="body-sm" tone="muted" className="workspace-group-card-handle">
                  @{group.handle}
                </Text>
              )}
            </div>
          </IntentLink>
          <Badge variant="neutral">{group.roleLabel}</Badge>
        </div>
        {description && (
          <ExpandableText lines={2} className="workspace-group-card-bio expandable-fade">
            <Text size="body-sm" className="workspace-group-card-bio-text prewrap" dir="auto">
              {description}
            </Text>
          </ExpandableText>
        )}
      </div>

      <div className="workspace-group-card-foot">
        <button
          type="button"
          className="workspace-group-card-toggle"
          aria-expanded={membersOpen}
          onClick={() => setMembersOpen((open) => !open)}
        >
          {members && members.length > 0 ? (
            <AvatarStack
              avatars={members.map((m) => toAvatarProps(m.actor))}
              max={4}
              ring="panel"
            />
          ) : (
            <Users size={15} aria-hidden />
          )}
          <span className="workspace-group-card-toggle-label">
            {formatMemberCount(memberCount)}
          </span>
          <ChevronDown
            size={14}
            className="workspace-group-card-chevron"
            data-open={membersOpen || undefined}
            aria-hidden
          />
        </button>

        <div className="workspace-group-card-actions">
          <IntentLink href={profileHref} className="workspace-group-card-link">
            Public profile
          </IntentLink>
          <Button
            variant="secondary"
            size="sm"
            loading={opening}
            onClick={() => void openWorkspace()}
          >
            Open workspace
          </Button>
        </div>
      </div>

      {membersOpen && (
        <div className="workspace-group-members">
          {members === null ? (
            <Text size="body-sm" tone="muted">
              Members couldn&apos;t be loaded right now.
            </Text>
          ) : members.length === 0 ? (
            <Text size="body-sm" tone="muted">
              No members found.
            </Text>
          ) : (
            <ul
              className="divided workspace-group-members-list"
              aria-label={`${groupName} members`}
            >
              {members.map(({ actor, roleLabel }) => (
                <li key={actor.did} className="workspace-group-member-row">
                  <IntentLink href={getActorHref(actor)} className="workspace-group-member-link">
                    <Avatar {...toAvatarProps(actor)} size="sm" />
                    <span className="workspace-group-member-text">
                      <span className="workspace-group-member-name" dir="auto">
                        {getActorName(actor)}
                      </span>
                      {actor.handle && (
                        <span className="workspace-group-member-handle">@{actor.handle}</span>
                      )}
                    </span>
                  </IntentLink>
                  <Badge variant="neutral">{roleLabel}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function OverviewOrganizationRow({ organization }: { organization: Organization }) {
  const { opening, openWorkspace } = useOpenWorkspace(organization.did, getActorName(organization));
  const secondary = [organization.roleLabel, organization.handle && `@${organization.handle}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="overview-org-item">
      <div className="overview-org-identity">
        <Avatar {...toAvatarProps(organization)} size="sm" />
        <div className="overview-org-text">
          <span className="overview-org-name" dir="auto">
            {getActorName(organization)}
          </span>
          {secondary && <span className="overview-org-meta">{secondary}</span>}
        </div>
      </div>
      <div className="overview-org-actions">
        <Button
          variant="secondary"
          size="sm"
          loading={opening}
          onClick={() => void openWorkspace()}
        >
          Open workspace
        </Button>
        <Button href={getActorHref(organization)} variant="ghost" size="sm">
          Public profile
        </Button>
      </div>
    </li>
  );
}

/** Non-clickable organization list for the workspace Overview sidebar with explicit workspace/profile actions. */
export function OverviewOrganizationsList({
  organizations,
}: {
  organizations: readonly Organization[];
}) {
  return (
    <ul className="overview-rows divided">
      {organizations.map((organization) => (
        <OverviewOrganizationRow key={organization.did} organization={organization} />
      ))}
    </ul>
  );
}

/** Interactive grid of organization cards with inline expandable member lists and workspace switching. */
export function WorkspaceGroupsList({ entries }: { entries: readonly WorkspaceGroupEntry[] }) {
  return (
    <ul className="workspace-groups-grid">
      {entries.map((entry) => (
        <GroupCard key={entry.group.did} entry={entry} />
      ))}
    </ul>
  );
}

/** Skeleton shaped like WorkspaceGroupsList with square organization avatars. */
export function WorkspaceGroupsListSkeleton() {
  return (
    <div className="workspace-groups-grid" aria-hidden>
      {getSkeletonKeys(4).map((slot) => (
        <div key={slot} className="workspace-group-card">
          <div className="workspace-group-card-body">
            <div className="skeleton-identity">
              <Skeleton variant="box" className="skeleton-org-avatar" />
              <Skeleton variant="text" lines={2} />
            </div>
          </div>
          <div className="workspace-group-card-foot">
            <Skeleton variant="line" className="skeleton-meta" />
          </div>
        </div>
      ))}
    </div>
  );
}
