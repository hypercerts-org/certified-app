// A profile's organizations: those the account belongs to and accepted
// publicly, each with its role and latest projects. Only memberships both
// sides stated show: the organization published a membership badge award for
// the account, and the account accepted it (queries/organizations.ts).

import { Heading, IdentityRow, Text } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { identityOf } from "@/components/actor";
import { ProjectCardView } from "@/components/cards";
import { IntentLink } from "@/components/intent-link";
import { getOrganizationsWithProjects } from "@/lib/hypercerts/queries";
import type { OrganizationMembership } from "@/lib/hypercerts/views";
import { actorHref } from "@/lib/routes";

/** "Programme lead · Since March 2026", or whichever of the two there is. */
export function membershipLine(membership: Pick<OrganizationMembership, "role" | "since">) {
  return [membership.role, membership.since && `Since ${membership.since}`]
    .filter(Boolean)
    .join(" · ");
}

/** The card, or nothing when the account shows no organizations. */
export async function ProfileOrganizations({ did }: { did: string }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const organizations = await getOrganizationsWithProjects(did);
  if (organizations.length === 0) return null;
  return (
    <section className="about-card" aria-labelledby="organizations-heading">
      <Heading level={2} size="heading" id="organizations-heading">
        Organizations
      </Heading>
      <ul className="divided profile-organizations">
        {organizations.map((membership) => {
          const { organization, projects } = membership;
          const href = actorHref(organization);
          return (
            <li key={membership.awardUri} className="profile-organization">
              <IdentityRow
                {...identityOf(organization)}
                href={href}
                secondary={membershipLine(membership) || undefined}
              />
              {projects.items.length > 0 && (
                <ul className="card-gallery">
                  {projects.items.map((project) => (
                    <ProjectCardView key={project.uri} project={project} />
                  ))}
                </ul>
              )}
              {projects.cursor && (
                <Text size="body-sm">
                  <IntentLink href={`${href}/projects`}>All projects</IntentLink>
                </Text>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
