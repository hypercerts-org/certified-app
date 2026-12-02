import { Suspense } from "react";
import { RecordComments } from "@/components/comments";
import { JsonLd } from "@/components/json-ld";
import { ProfileFeedSkeleton } from "@/components/profile-feed";
import { projectFrom } from "@/components/project-page";
import { RecordTimeline } from "@/components/record-timeline";
import { actorSegment } from "@/lib/routes";
import { projectJsonLd } from "@/lib/seo";

async function Overview({ params }: Pick<PageProps<"/[actor]/project/[rkey]">, "params">) {
  const { project, uri, base } = await projectFrom(params);
  const slug = project.author.handle ?? project.author.did;
  const canonicalPath = `/${actorSegment(slug)}/project/${project.rkey}`;
  return (
    <div className="stack">
      <JsonLd data={projectJsonLd(project, canonicalPath)} />
      <RecordTimeline
        uri={uri}
        owner={project.author}
        href={base}
        noun="project"
        title={project.title}
      />
      <RecordComments subject={uri} />
    </div>
  );
}

/** What happened in the project, newest first: its default tab. */
export default function ProjectOverviewPage(props: PageProps<"/[actor]/project/[rkey]">) {
  return (
    <Suspense fallback={<ProfileFeedSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
