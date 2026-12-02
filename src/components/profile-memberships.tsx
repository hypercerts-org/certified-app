// The organizations an account is a member of, on its profile's Overview
// (TECH-959): each organization the account agreed to show, with the role it
// gave and its newest projects, in a card of its own apart from what the
// account did itself (the feed). The rules are in membership-awards.ts.
//
// Whoever acts as the account also sees, labeled as only theirs, each
// organization that listed it and waits for an answer, and in the card the
// ones it hid, so it can change its mind either way. Every answer is a badge
// response, a public record, written as Workspace → Badges writes one.

import { Badge, Heading, IdentityLink, IdentityRow, Text } from "@hypercerts-org/ui-react";
import { ChevronRight, EyeOff } from "lucide-react";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { identityOf } from "@/components/actor";
import { BadgeResponseButtons, type ResponseWords } from "@/components/badge-dialogs";
import { IntentLink } from "@/components/intent-link";
import { ProjectRow, RecordRowSkeleton } from "@/components/records";
import { PartSlot } from "@/components/tile-slot";
import { getActingAs } from "@/lib/acting-as";
import { nameOf } from "@/lib/format";
import {
  getMemberOf,
  getOwnMemberships,
  listProjectsPage,
  type MemberOf,
} from "@/lib/hypercerts/queries";
import { actorHref } from "@/lib/routes";

/** An organization's newest projects under it. */
const PROJECTS_SHOWN = 2;
/** Organizations asked about at once; the rest follow as these are answered. */
const PROMPTS_SHOWN = 5;

const ANSWER: ResponseWords = {
  accept: "Show on profile",
  reject: "Don't show",
  accepted: "Membership shown on your profile",
  rejected: "Membership hidden from your profile",
};

/** Its children for whoever acts as the account; nothing for anyone else. */
export function ForAccount({ did, children }: { did: string; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <IfActingAs did={did}>{children}</IfActingAs>
    </Suspense>
  );
}

async function IfActingAs({ did, children }: { did: string; children: ReactNode }) {
  return (await getActingAs()) === did ? children : null;
}

/** Says that what it marks is for the account alone. */
function OnlyYou() {
  return (
    <Text as="span" size="body-sm" tone="muted" className="only-you">
      <EyeOff size={14} aria-hidden />
      Only you see this
    </Text>
  );
}

/**
 * The account's answer buttons for a membership, named for its organization.
 * `kind` is what the account answered so far.
 */
function Answer({
  did,
  membership,
  kind,
}: {
  did: string;
  membership: MemberOf;
  kind: "awaiting" | "accepted" | "rejected";
}) {
  return (
    <BadgeResponseButtons
      repo={did}
      awardUri={membership.awardUri}
      badgeUri={membership.badgeUri}
      kind={kind}
      words={ANSWER}
      about={nameOf(membership.organization)}
    />
  );
}

/**
 * For the account itself (the caller decides who that is): each organization
 * waiting for its answer, and a word when there were more listings than were
 * read.
 */
export async function MembershipPrompts({ did }: { did: string }) {
  const [own, { more }] = await Promise.all([getOwnMemberships(did), getMemberOf(did)]);
  const { pending } = own;
  const rest = pending.length - PROMPTS_SHOWN;
  return (
    <>
      {pending.slice(0, PROMPTS_SHOWN).map((membership) => (
        <div key={membership.awardUri} className="membership-prompt">
          <div className="membership-prompt-text">
            <OnlyYou />
            <Text>
              <IdentityLink
                {...identityOf(membership.organization)}
                href={actorHref(membership.organization)}
                avatar={false}
              />{" "}
              lists you as a member{membership.role && <> ({membership.role})</>}. Show it on your
              profile? Your answer is saved publicly.
            </Text>
          </div>
          <div className="badge-row-actions">
            <Answer did={did} membership={membership} kind="awaiting" />
          </div>
        </div>
      ))}
      {rest > 0 && (
        <Text size="body-sm" tone="muted">
          +{rest} more {rest === 1 ? "organization lists" : "organizations list"} you as a member.
        </Text>
      )}
      {(more || own.more) && (
        <div className="membership-prompt">
          <div className="membership-prompt-text">
            <OnlyYou />
            <Text>
              More organizations list you than this page can read, so some memberships may be
              missing here.
            </Text>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * "Member of": nothing when the account shows no memberships, unless it is
 * the account looking and it has hidden some. Streamed per visit, like the
 * feed.
 */
export async function MemberOfSection({ did }: { did: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const { shown } = await getMemberOf(did);
  if (shown.length === 0) {
    return (
      <ForAccount did={did}>
        <HiddenOnly did={did} />
      </ForAccount>
    );
  }
  return (
    <MemberOfCard>
      {shown.map((membership) => (
        <li key={membership.awardUri} className="member-of-org">
          <Organization
            membership={membership}
            end={
              <ForAccount did={did}>
                <span className="member-of-actions">
                  <OnlyYou />
                  <Answer did={did} membership={membership} kind="accepted" />
                </span>
              </ForAccount>
            }
          />
          <div className="member-of-projects">
            <PartSlot skeleton={<ProjectsSkeleton />}>
              <OrganizationProjects organization={membership.organization} />
            </PartSlot>
          </div>
        </li>
      ))}
      <ForAccount did={did}>
        <Hidden did={did} />
      </ForAccount>
    </MemberOfCard>
  );
}

function MemberOfCard({ children }: { children: ReactNode }) {
  return (
    <section className="member-of-card" aria-labelledby="member-of-heading">
      <Heading level={2} size="heading" id="member-of-heading">
        Member of
      </Heading>
      <ul className="people-list divided">{children}</ul>
    </section>
  );
}

/** For the account: the card with only the memberships it hid, when it has some. */
async function HiddenOnly({ did }: { did: string }) {
  const { hidden } = await getOwnMemberships(did);
  if (hidden.length === 0) return null;
  return (
    <MemberOfCard>
      <HiddenRows did={did} hidden={hidden} />
    </MemberOfCard>
  );
}

/** For the account: the memberships it hid, after those it shows. */
async function Hidden({ did }: { did: string }) {
  const { hidden } = await getOwnMemberships(did);
  return <HiddenRows did={did} hidden={hidden} />;
}

function HiddenRows({ did, hidden }: { did: string; hidden: MemberOf[] }) {
  return hidden.map((membership) => (
    <li key={membership.awardUri} className="member-of-org">
      <Organization
        membership={membership}
        end={
          <span className="member-of-actions">
            <Badge variant="tag">Hidden</Badge>
            <OnlyYou />
            <Answer did={did} membership={membership} kind="rejected" />
          </span>
        }
      />
    </li>
  ));
}

/** The organization, the account's role there under its name, and what goes at the end. */
function Organization({ membership, end }: { membership: MemberOf; end: ReactNode }) {
  return (
    <div className="people-row member-of-row">
      <IdentityRow
        {...identityOf(membership.organization)}
        href={actorHref(membership.organization)}
        secondary={membership.role ?? undefined}
      />
      {end}
    </div>
  );
}

/** The organization's newest projects as rows, and the way to the rest. */
async function OrganizationProjects({ organization }: { organization: MemberOf["organization"] }) {
  const page = await listProjectsPage({ author: organization.did, limit: PROJECTS_SHOWN });
  if (page.items.length === 0) return null;
  return (
    <>
      <ul className="list-items divided">
        {page.items.map((project) => (
          <li key={project.uri} className="list-item">
            <ProjectRow project={project} />
          </li>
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

function ProjectsSkeleton() {
  return (
    <div aria-hidden>
      <RecordRowSkeleton />
      <RecordRowSkeleton />
    </div>
  );
}
