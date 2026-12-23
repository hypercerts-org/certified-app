// /[actor]: the profile's Overview, with the About text and the account's feed.

import { ExpandableText, Heading, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ProfileFeed, ProfileFeedSkeleton } from "@/components/feed/profile-feed";
import { JsonLd } from "@/components/ui/json-ld";
import { nameOf } from "@/lib/format";
import { actorSegment } from "@/lib/navigation/routes";
import { safeDecode } from "@/lib/records/validate";
import { getActor, getProfileFeed } from "@/server/hypercerts/queries";
import type { ActorCard } from "@/server/hypercerts/views";
import { indexableAccount } from "@/server/routing/profile-route";
import { pageMetadata, profileJsonLd, trimMetaDescription } from "@/server/seo/metadata";

// The profile's Overview, the left column under the tabs: About (an
// organization's long description) as the first card, then the feed of what
// the account did, newest first. The figures and facts are in the right
// column (the layout's), and who endorsed and follows the account in the
// header, so nothing here repeats them.

export async function generateMetadata({ params }: PageProps<"/[actor]">): Promise<Metadata> {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  if (!actor) return { title: "Not found", robots: { index: false } };
  const name = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  const bio = actor.profile.description || actor.longDescription;
  const fallback = actor.handle
    ? `${name} (@${actor.handle}) on Certified: projects, badges, and endorsements.`
    : `${name} on Certified: projects, badges, and endorsements.`;
  return pageMetadata({
    title: actor.handle && name !== `@${actor.handle}` ? `${name} (@${actor.handle})` : name,
    description: trimMetaDescription(bio, fallback),
    path: `/${actorSegment(slug)}`,
    type: "profile",
    routeOgImage: true,
    noIndex: !(await indexableAccount(actor)),
  });
}

/** The profile's activity feed, streamed in per visit. */
async function Feed({ owner }: { owner: ActorCard }) {
  await connection(); // per visit: not in the cached page (profile layout)
  const initial = await getProfileFeed(owner.did);
  return <ProfileFeed owner={owner} initial={initial} />;
}

async function Overview({ params }: Pick<PageProps<"/[actor]">, "params">) {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  if (!actor) notFound();
  // An organization's longer description always lives in its own About card.
  const about = actor.longDescription;
  const owner: ActorCard = {
    did: actor.did,
    handle: actor.handle,
    displayName: actor.displayName,
    description: null,
    avatarUrl: actor.avatarUrl,
    isOrganization: actor.isOrganization,
  };
  return (
    <div className="profile-overview">
      <JsonLd data={profileJsonLd(actor)} />
      {about && (
        <section className="about-card" aria-labelledby="about-heading">
          <Heading level={2} size="heading" id="about-heading">
            About
          </Heading>
          <ExpandableText lines={6} className="expandable-fade">
            <Text relaxed className="prewrap" dir="auto">
              {about}
            </Text>
          </ExpandableText>
        </section>
      )}
      <Suspense fallback={<ProfileFeedSkeleton />}>
        <Feed owner={owner} />
      </Suspense>
    </div>
  );
}

export default function ProfileOverviewPage(props: PageProps<"/[actor]">) {
  return (
    <Suspense fallback={<ProfileFeedSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
