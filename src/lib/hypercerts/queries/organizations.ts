// The organizations an account belongs to, as they published it: the
// membership badge awards an organization writes (through the group service)
// for its members, read from the API. A profile shows only those the member
// accepted; the member's workspace shows them all, to accept or decline.
import "server-only";

import { app } from "@hypercerts-org/api";
import { cacheTag } from "next/cache";
import { tags } from "../cache";
import {
  byOrganization,
  MEMBERSHIP_BADGE_TYPE,
  type OrganizationMembership,
  type Page,
  type ProjectCard,
  toOrganizationMembership,
} from "../views";
import { api, type Did, publicData, read, withHandlesIn } from "./client";
import { listProjectsPage } from "./work";

/** Pages of membership awards read per response, a hundred each. */
const MEMBERSHIP_PAGES = 2;

type Response = "accepted" | "rejected" | "unanswered";

async function membershipAwards(did: string, responses: Response[]) {
  "use cache";
  publicData(tags.badges(did));
  const now = Date.now();
  const memberships: OrganizationMembership[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MEMBERSHIP_PAGES; page++) {
    const out = await api.call(
      app.certified.badge.listBadgeAwards,
      { subjects: [did], badgeTypes: [MEMBERSHIP_BADGE_TYPE], responses, limit: 100, cursor },
      read(),
    );
    for (const award of out.badgeAwards) {
      const membership = toOrganizationMembership(award, now);
      if (membership) memberships.push(membership);
    }
    cursor = out.cursor;
    if (!cursor) break;
  }
  return withHandlesIn(byOrganization(memberships), "organization");
}

/** The organizations `did` belongs to and accepted publicly, most recently joined first. */
export async function getOrganizations(did: string): Promise<OrganizationMembership[]> {
  return membershipAwards(did, ["accepted"]);
}

/** An organization of the account's, with a first page of its projects. */
export type OrganizationWithProjects = OrganizationMembership & {
  projects: Page<ProjectCard>;
};

/** Projects shown per organization on a profile. */
const PROJECTS_PER_ORGANIZATION = 3;

/** The organizations `did` publicly belongs to, each with its latest projects. */
export async function getOrganizationsWithProjects(
  did: string,
): Promise<OrganizationWithProjects[]> {
  "use cache";
  publicData(tags.badges(did));
  const organizations = await getOrganizations(did);
  return Promise.all(
    organizations.map(async (membership) => {
      cacheTag(tags.projects(membership.organization.did));
      return {
        ...membership,
        projects: await listProjectsPage({
          author: membership.organization.did,
          limit: PROJECTS_PER_ORGANIZATION,
        }),
      };
    }),
  );
}

/**
 * Every current membership an organization published for `did`, for its
 * workspace: those awaiting an answer first, then accepted, then declined.
 */
export async function getMembershipAwards(did: string): Promise<OrganizationMembership[]> {
  const order: Record<Response, number> = { unanswered: 0, accepted: 1, rejected: 2 };
  const all = await membershipAwards(did, ["unanswered", "accepted", "rejected"]);
  return [...all].sort((a, b) => order[a.status] - order[b.status]);
}

/** Pages of a group's membership awards read for its member list, a hundred each. */
const MEMBER_ANSWER_PAGES = 10;

/** A member's answer to the membership award their organization published for them. */
export type MemberAnswer = "accepted" | "rejected" | "unanswered";

/**
 * How each member answered the membership awards organization `groupDid`
 * published, by award: for its member list. Newly published awards may take
 * a moment to be indexed, and are missing until then.
 */
export async function getMemberAnswers(groupDid: string): Promise<Record<string, MemberAnswer>> {
  "use cache";
  publicData(tags.badges(groupDid));
  const answers: Record<string, MemberAnswer> = {};
  let cursor: string | undefined;
  for (let page = 0; page < MEMBER_ANSWER_PAGES; page++) {
    const out = await api.call(
      app.certified.badge.listBadgeAwards,
      {
        authors: [groupDid as Did],
        badgeTypes: [MEMBERSHIP_BADGE_TYPE],
        responses: ["accepted", "rejected", "unanswered"],
        limit: 100,
        cursor,
      },
      read(),
    );
    for (const award of out.badgeAwards) answers[award.uri] = award.responseStatus;
    cursor = out.cursor;
    if (!cursor) break;
  }
  return answers;
}
