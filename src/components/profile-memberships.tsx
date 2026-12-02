// The organizations an account is a member of, on its profile's Overview
// (TECH-959): each organization the account agreed to show, with the role it
// gave and its newest projects, in a card of its own apart from what the
// account did itself (the feed). getMemberOf reads them; the rules are in
// membership-awards.ts.
//
// Whoever acts as the account also sees, at the top, each organization that
// listed it and waits for an answer, and in the card the ones it hid, so it
// can change its mind either way. Every answer is a badge response, written
// as Workspace → Badges writes one.

import { Badge, Heading, IdentityLink, IdentityRow, Text } from "@hypercerts-org/ui-react";
import { ChevronRight } from "lucide-react";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { identityOf } from "@/components/actor";
import { BadgeResponseButtons, type ResponseWords } from "@/components/badge-dialogs";
import { ProjectCardsSkeleton, ProjectCardView } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { getActingAs } from "@/lib/acting-as";
import { getMemberOf, listProjectsPage, type MemberOf } from "@/lib/hypercerts/queries";
import { actorHref } from "@/lib/routes";

/** An organization's newest projects under it. */
const PROJECTS_SHOWN = 2;

const ASK: ResponseWords = {
  accept: "Accept",
  reject: "Decline",
  accepted: "Membership shown on your profile",
  rejected: "Membership declined",
};

const CHANGE: ResponseWords = {
  accept: "Show on profile",
  reject: "Hide from profile",
  accepted: "Membership shown on your profile",
  rejected: "Membership hidden from your profile",
};

/** Its children for whoever acts as the account; nothing for anyone else. In Suspense. */
async function ForAccount({ did, children }: { did: string; children: ReactNode }) {
  return (await getActingAs()) === did ? children : null;
}

/**
 * For whoever acts as the account: each organization that lists it as a
 * member and waits for its answer. Nothing for anyone else. In Suspense.
 */
export async function MembershipPrompts({ did }: { did: string }) {
  if ((await getActingAs()) !== did) return null;
  const { pending } = await getMemberOf(did);
  return pending.map((membership) => (
    <div key={membership.awardUri} className="membership-prompt">
      <Text>
        <IdentityLink
          {...identityOf(membership.organization)}
          href={actorHref(membership.organization)}
          avatar={false}
        />{" "}
        lists you as a member. Show it on your profile?
      </Text>
      <div className="badge-row-actions">
        <BadgeResponseButtons
          repo={did}
          awardUri={membership.awardUri}
          badgeUri={membership.badgeUri}
          kind="awaiting"
          words={ASK}
        />
      </div>
    </div>
  ));
}

/**
 * "Member of": nothing when the account shows no memberships, unless it is
 * the account looking and it has hidden some. Streamed per visit, like the
 * feed.
 */
export async function MemberOfSection({ did }: { did: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const { shown, hidden } = await getMemberOf(did);
  if (shown.length > 0) return <MemberOfCard did={did} shown={shown} hidden={hidden} />;
  if (hidden.length === 0) return null;
  return (
    <Suspense fallback={null}>
      <ForAccount did={did}>
        <MemberOfCard did={did} shown={[]} hidden={hidden} />
      </ForAccount>
    </Suspense>
  );
}

function MemberOfCard({
  did,
  shown,
  hidden,
}: {
  did: string;
  shown: MemberOf[];
  hidden: MemberOf[];
}) {
  return (
    <section className="member-of-card" aria-labelledby="member-of-heading">
      <Heading level={2} size="heading" id="member-of-heading">
        Member of
      </Heading>
      <ul className="people-list divided">
        {shown.map((membership) => (
          <li key={membership.awardUri} className="member-of-org">
            <Organization membership={membership}>
              <Suspense fallback={null}>
                <ForAccount did={did}>
                  <BadgeResponseButtons
                    repo={did}
                    awardUri={membership.awardUri}
                    badgeUri={membership.badgeUri}
                    kind="accepted"
                    words={CHANGE}
                  />
                </ForAccount>
              </Suspense>
            </Organization>
            <Suspense fallback={<ProjectCardsSkeleton count={PROJECTS_SHOWN} />}>
              <OrganizationProjects organization={membership.organization} />
            </Suspense>
          </li>
        ))}
        {hidden.length > 0 && (
          <Suspense fallback={null}>
            <ForAccount did={did}>
              {hidden.map((membership) => (
                <li key={membership.awardUri} className="member-of-org">
                  <Organization membership={membership}>
                    <Badge variant="tag">Hidden</Badge>
                    <BadgeResponseButtons
                      repo={did}
                      awardUri={membership.awardUri}
                      badgeUri={membership.badgeUri}
                      kind="rejected"
                      words={CHANGE}
                    />
                  </Organization>
                </li>
              ))}
            </ForAccount>
          </Suspense>
        )}
      </ul>
    </section>
  );
}

/** The organization, its role for the account under its name, and what goes at the end. */
function Organization({ membership, children }: { membership: MemberOf; children: ReactNode }) {
  return (
    <div className="people-row">
      <IdentityRow
        {...identityOf(membership.organization)}
        href={actorHref(membership.organization)}
        secondary={membership.role ?? undefined}
      />
      <span className="people-row-end">{children}</span>
    </div>
  );
}

/** The organization's newest projects, and the way to the rest. */
async function OrganizationProjects({ organization }: { organization: MemberOf["organization"] }) {
  const page = await listProjectsPage({ author: organization.did, limit: PROJECTS_SHOWN });
  if (page.items.length === 0) return null;
  return (
    <>
      <ul className="card-gallery">
        {page.items.map((project) => (
          <ProjectCardView key={project.uri} project={project} />
        ))}
      </ul>
      {page.cursor && (
        <IntentLink href={`${actorHref(organization)}/projects`} className="member-of-more">
          All projects
          <ChevronRight size={16} aria-hidden />
        </IntentLink>
      )}
    </>
  );
}
