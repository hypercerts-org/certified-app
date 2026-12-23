// The shared content of a profile's Endorsements and Followers tabs.

import { Suspense } from "react";
import { PeopleList, PeopleListSkeleton } from "@/components/accounts/people-list";
import { ThumbsUp } from "@/components/icons";
import {
  FollowAccountsList,
  FollowingLists,
  NofollowLinks,
} from "@/components/social/follow-lists";
import { ProfileTabs, SegmentedLinksSkeleton } from "@/components/ui/route-tabs";
import { formatCount } from "@/lib/format";
import {
  getEndorsements,
  getFollowCounts,
  listEndorsements,
  listFollows,
  listProjectsFollowed,
} from "@/server/hypercerts/queries";
import { profileActor } from "@/server/routing/profile-route";

/** A sub-tab's count, as the Badges tabs show theirs; none when there are none. */
const tabCount = (n: number) => (n > 0 ? formatCount(n) : undefined);

async function EndorsementsContent({
  params,
  tab,
}: {
  params: Promise<{ actor: string }>;
  tab: "received" | "given";
}) {
  const { actor, base } = await profileActor(params);
  const [page, counts] = await Promise.all([
    listEndorsements(actor.did, tab),
    getEndorsements(actor.did),
  ]);
  return (
    <div className="profile-list-page">
      <ProfileTabs
        label="Endorsements"
        variant="segmented"
        tabs={[
          {
            label: "Received",
            href: `${base}/endorsements`,
            count: tabCount(counts.receivedCount),
          },
          {
            label: "Given",
            href: `${base}/endorsements/given`,
            count: tabCount(counts.given),
          },
        ]}
      />
      <PeopleList
        page={page}
        empty={tab === "received" ? "No endorsements received yet" : "No endorsements given yet"}
        icon={ThumbsUp}
      />
    </div>
  );
}

/** Shared profile Endorsements tab page (Received or Given). */
export function ProfileEndorsementsView({
  params,
  tab,
}: {
  params: Promise<{ actor: string }>;
  tab: "received" | "given";
}) {
  return (
    <Suspense
      fallback={
        <div className="profile-list-page">
          <SegmentedLinksSkeleton
            labels={["Received", "Given"]}
            current={tab === "received" ? "Received" : "Given"}
          />
          <PeopleListSkeleton />
        </div>
      }
    >
      <EndorsementsContent params={params} tab={tab} />
    </Suspense>
  );
}

async function FollowsContent({
  params,
  tab,
}: {
  params: Promise<{ actor: string }>;
  tab: "followers" | "following";
}) {
  const { actor, base } = await profileActor(params);
  const [page, counts, projects] = await Promise.all([
    listFollows(actor.did, tab),
    getFollowCounts(actor.did),
    tab === "following" ? listProjectsFollowed(actor.did) : Promise.resolve(null),
  ]);
  return (
    <div className="profile-list-page">
      <ProfileTabs
        label="Follows"
        variant="segmented"
        tabs={[
          {
            label: "Followers",
            href: `${base}/followers`,
            count: tabCount(counts.followers),
          },
          {
            label: "Following",
            href: `${base}/following`,
            count: tabCount(counts.following),
          },
        ]}
      />
      <NofollowLinks>
        {projects ? (
          <FollowingLists
            did={actor.did}
            accounts={page}
            projects={projects}
            path={`${base}/following`}
          />
        ) : (
          <FollowAccountsList
            initial={page}
            target={{ kind: "followers", actor: actor.did }}
            empty="No followers yet"
          />
        )}
      </NofollowLinks>
    </div>
  );
}

/** Shared profile Follows tab page (Followers or Following). */
export function ProfileFollowsView({
  params,
  tab,
}: {
  params: Promise<{ actor: string }>;
  tab: "followers" | "following";
}) {
  return (
    <Suspense
      fallback={
        <div className="profile-list-page">
          <SegmentedLinksSkeleton
            labels={["Followers", "Following"]}
            current={tab === "followers" ? "Followers" : "Following"}
          />
          <PeopleListSkeleton />
        </div>
      }
    >
      <FollowsContent params={params} tab={tab} />
    </Suspense>
  );
}
