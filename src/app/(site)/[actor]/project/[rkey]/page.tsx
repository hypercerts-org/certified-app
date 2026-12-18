import { ExpandableText, Heading } from "@hypercerts-org/ui-react";
import { Suspense } from "react";
import { JsonLd } from "@/components/json-ld";
import { ProfileFeedSkeleton } from "@/components/profile-feed";
import { projectFrom } from "@/components/project-page";
import { RecordTimeline } from "@/components/record-timeline";
import { RichText } from "@/components/rich-text";
import { withAuthorHandle } from "@/lib/record-params";
import type { RichText as RichTextValue } from "@/lib/rich-text";
import { actorSegment } from "@/lib/routes";
import { projectJsonLd } from "@/lib/seo";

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
  const { project, uri, base } = await projectFrom(params);
  const author = await withAuthorHandle(project.author);
  const canonicalPath = `/${actorSegment(author.handle ?? author.did)}/project/${project.rkey}`;
  return (
    <div className="profile-overview">
      <JsonLd data={projectJsonLd({ ...project, author }, canonicalPath)} />
      <AboutCard description={project.description} />
      <RecordTimeline uri={uri} owner={project.author} href={base} noun="project" />
    </div>
  );
}

/** Project About card and timeline, newest first: its default tab. */
export default function ProjectOverviewPage(props: PageProps<"/[actor]/project/[rkey]">) {
  return (
    <Suspense fallback={<ProfileFeedSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
