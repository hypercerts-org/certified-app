"use client";

import {
  Avatar,
  AvatarStack,
  Badge,
  ExpandableText,
  Heading,
  Skeleton,
  Text,
} from "@hypercerts-org/ui-react";
import { ChevronDown, Users } from "lucide-react";
import { useState } from "react";
import { avatarOf } from "@/components/actor";
import { skeletonSlots } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { nameOf } from "@/lib/format";
import type { GroupMemberRow, Organization } from "@/lib/organizations";
import { actorHref } from "@/lib/routes";

export type WorkspaceGroupEntry = {
  group: Organization;
  members: GroupMemberRow[] | null;
};

function memberCountLabel(count: number | null): string {
  if (count === null) return "Members";
  return count === 1 ? "1 member" : `${count} members`;
}

function GroupCard({ entry }: { entry: WorkspaceGroupEntry }) {
  const { group, members } = entry;
  const [membersOpen, setMembersOpen] = useState(false);

  const groupName = nameOf(group);
  const profileHref = actorHref(group);
  const memberCount = members?.length ?? null;
  const description = group.description?.trim() || null;

  return (
    <li className="workspace-group-card">
      <div className="workspace-group-card-body">
        <div className="workspace-group-card-head">
          <IntentLink href={profileHref} className="workspace-group-card-identity">
            <Avatar {...avatarOf(group)} size="md" />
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
            <AvatarStack avatars={members.map((m) => avatarOf(m.actor))} max={4} ring="panel" />
          ) : (
            <Users size={15} aria-hidden />
          )}
          <span className="workspace-group-card-toggle-label">{memberCountLabel(memberCount)}</span>
          <ChevronDown
            size={14}
            className="workspace-group-card-chevron"
            data-open={membersOpen || undefined}
            aria-hidden
          />
        </button>

        <IntentLink href={profileHref} className="workspace-group-card-link">
          Public profile
        </IntentLink>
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
                  <IntentLink href={actorHref(actor)} className="workspace-group-member-link">
                    <Avatar {...avatarOf(actor)} size="sm" />
                    <span className="workspace-group-member-text">
                      <span className="workspace-group-member-name" dir="auto">
                        {nameOf(actor)}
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

/** Interactive grid of group cards with inline expandable member lists. */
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
      {skeletonSlots(4).map((slot) => (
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
