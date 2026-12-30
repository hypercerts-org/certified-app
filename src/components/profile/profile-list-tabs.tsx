// The shared content of a profile's Endorsements and Followers tabs.

import { ThumbsUp } from "@hypercerts-org/ui-react/icons";
import { Suspense } from "react";
import { PeopleList, PeopleListSkeleton } from "@/components/accounts/people-list";
import {
  FollowAccountsList,
  FollowingLists,
  NofollowLinks,
} from "@/components/social/follow-lists";
import { ProfileTabs, SegmentedLinksSkeleton } from "@/components/ui/route-tabs";
import { formatCount } from "@/lib/format";
import {
  getAccountStats,
  getEndorsements,
  getFollowedProjects,
  getFollows,
} from "@/server/hypercerts/queries";
import type { Profile } from "@/server/routing/profile-route";

/** A sub-tab's count, as the Badges tabs show theirs; none when there are none. */
const formatTabCount = (n: number) => (n > 0 ? formatCount(n) : undefined);

async function EndorsementsContent({
  loading,
  tab,
}: {
  loading: Promise<Profile>;
  tab: "received" | "given";
}) {
  const { actor, base } = await loading;
  const [page, [counts]] = await Promise.all([
    getEndorsements(actor.did, tab),
    getAccountStats(actor.did),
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
            count: formatTabCount(counts.endorsementsReceived),
          },
          {
            label: "Given",
            href: `${base}/endorsements/given`,
            count: formatTabCount(counts.endorsementsGiven),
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
  loading,
  tab,
}: {
  loading: Promise<Profile>;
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
      <EndorsementsContent loading={loading} tab={tab} />
    </Suspense>
  );
}

async function FollowsContent({
  loading,
  tab,
}: {
  loading: Promise<Profile>;
  tab: "followers" | "following";
}) {
  const { actor, base } = await loading;
  const [page, [counts], projects] = await Promise.all([
    getFollows(actor.did, tab),
    getAccountStats(actor.did),
    tab === "following" ? getFollowedProjects(actor.did) : Promise.resolve(null),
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
            count: formatTabCount(counts.followers),
          },
          {
            label: "Following",
            href: `${base}/following`,
            count: formatTabCount(counts.following),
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
  loading,
  tab,
}: {
  loading: Promise<Profile>;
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
      <FollowsContent loading={loading} tab={tab} />
    </Suspense>
  );
}
