// /[actor]/project/[rkey]: project About card and timeline, newest first: its
// default tab.

import { ExpandableText, Heading } from "@hypercerts-org/ui-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileFeedSkeleton } from "@/components/feed/profile-feed";
import { RecordTimeline } from "@/components/records/record-timeline";
import { JsonLd } from "@/components/ui/json-ld";
import { RichText } from "@/components/ui/rich-text";
import { getActorSegment } from "@/lib/navigation/routes";
import type { RichText as RichTextValue } from "@/lib/records/rich-text";
import { getProjectByRoute, withAuthorHandle } from "@/server/routing/record-params";
import { buildProjectJsonLd } from "@/server/seo/metadata";

function AboutCard({ description }: { description: RichTextValue | null }) {
  if (!description) return null;
  return (
    <section className="about-card" aria-labelledby="about-heading">
      <Heading level={2} size="heading" id="about-heading">
        About
      </Heading>
      <ExpandableText lines={6} className="expandable-fade">
        <RichText text={description} />
      </ExpandableText>
    </section>
  );
}

async function Overview({ params }: Pick<PageProps<"/[actor]/project/[rkey]">, "params">) {
  const projectRoute = await getProjectByRoute(await params);
  if (!projectRoute) notFound();
  const { project, uri, base } = projectRoute;
  const author = await withAuthorHandle(project.author);
  const canonicalPath = `/${getActorSegment(author.handle ?? author.did)}/project/${project.rkey}`;
  return (
    <div className="profile-overview">
      <JsonLd data={buildProjectJsonLd({ ...project, author }, canonicalPath)} />
      <AboutCard description={project.description} />
      <RecordTimeline uri={uri} owner={project.author} href={base} noun="project" />
    </div>
  );
}

export default function ProjectOverviewPage(props: PageProps<"/[actor]/project/[rkey]">) {
  return (
    <Suspense fallback={<ProfileFeedSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
