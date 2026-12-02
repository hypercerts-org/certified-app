import { ExpandableText, Heading, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { JsonLd } from "@/components/json-ld";
import { ProfileFeed, ProfileFeedSkeleton } from "@/components/profile-feed";
import { ForAccount, MemberOfSection, MembershipPrompts } from "@/components/profile-memberships";
import { TileSlot } from "@/components/tile-slot";
import { nameOf } from "@/lib/format";
import { getActor, getProfileFeed } from "@/lib/hypercerts/queries";
import type { ActorCard } from "@/lib/hypercerts/views";
import { actorSegment } from "@/lib/routes";
import { pageMetadata, profileJsonLd, trimMetaDescription } from "@/lib/seo";
import { safeDecode } from "@/lib/validate";

// The profile's Overview, the left column under the tabs: About (an
// organization's long description) as the first card, then the organizations
// the account is a member of, then the feed of what the account did, newest
// first. The figures and facts are in the right column (the layout's), and
// who endorsed and follows the account in the header, so nothing here
// repeats them.

export async function generateMetadata({ params }: PageProps<"/[actor]">): Promise<Metadata> {
  const id = safeDecode((await params).actor);
  const actor = id ? await getActor(id) : null;
  if (!actor) return { title: "Not found", robots: { index: false } };
  const name = nameOf(actor);
  const slug = actor.handle ?? actor.did;
  const bio = actor.profile.description || actor.longDescription;
  const fallback = actor.handle
    ? `${name} (@${actor.handle}) on Certified — projects, activities, badges and endorsements.`
    : `${name} on Certified — projects, activities, badges and endorsements.`;
  const image = actor.bannerUrl ?? actor.avatarFullUrl;
  return pageMetadata({
    title: actor.handle && name !== `@${actor.handle}` ? `${name} (@${actor.handle})` : name,
    description: trimMetaDescription(bio, fallback),
    path: `/${actorSegment(slug)}`,
    image,
    card: actor.bannerUrl
      ? "summary_large_image"
      : actor.avatarFullUrl
        ? "summary"
        : "summary_large_image",
    type: "profile",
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
  // The header's lead is the bio, so an organization's longer description
  // gets a card of its own.
  const about = actor.profile.description.trim() ? actor.longDescription : null;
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
      <TileSlot title="Member of" skeleton={null}>
        <ForAccount did={actor.did}>
          <MembershipPrompts did={actor.did} />
        </ForAccount>
        <MemberOfSection did={actor.did} />
      </TileSlot>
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
