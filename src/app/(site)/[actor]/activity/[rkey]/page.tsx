// /[actor]/activity/[rkey]: the activity's text, then what happened in it: its
// default tab.

import { Text } from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileFeedSkeleton } from "@/components/feed/profile-feed";
import { RecordTimeline } from "@/components/records/record-timeline";
import { RecordComments } from "@/components/social/comments";
import { JsonLd } from "@/components/ui/json-ld";
import { RichText } from "@/components/ui/rich-text";
import { getActorSegment } from "@/lib/navigation/routes";
import { getLead } from "@/lib/records/rich-text";
import { getRkeyFromUri } from "@/server/hypercerts/views";
import { getActivityByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { buildActivityJsonLd } from "@/server/seo/metadata";

async function Overview({ params }: Pick<PageProps<"/[actor]/activity/[rkey]">, "params">) {
  const activityRoute = await getActivityByRoute(await params);
  if (!activityRoute) notFound();
  const { activity, uri, base } = activityRoute;
  const author = await withAuthorHandle(activity.author);
  const canonicalPath = `/${getActorSegment(author.handle ?? author.did)}/activity/${getRkeyFromUri(activity.uri)}`;
  const lead = getLead(activity.shortDescription, activity.description);
  const text = lead || activity.description;
  return (
    <div className="stack">
      <JsonLd data={buildActivityJsonLd({ ...activity, author }, canonicalPath)} />
      {/* The short description leads; the full text follows, never cut. */}
      {text && (
        <article className="activity-body">
          {lead && (
            <Text className="activity-lead" dir="auto">
              {lead}
            </Text>
          )}
          {activity.description && <RichText text={activity.description} />}
        </article>
      )}
      <Suspense fallback={<ProfileFeedSkeleton />}>
        <RecordTimeline
          uri={uri}
          owner={activity.author}
          href={base}
          noun="activity"
          emptyless={Boolean(text)}
        />
      </Suspense>
      <RecordComments subject={uri} />
    </div>
  );
}

export default function ActivityOverviewPage(props: PageProps<"/[actor]/activity/[rkey]">) {
  return (
    <Suspense fallback={<ProfileFeedSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
