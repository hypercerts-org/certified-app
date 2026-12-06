import { ExpandableText, Heading } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { JsonLd } from "@/components/json-ld";
import { ProfileFeedSkeleton } from "@/components/profile-feed";
import { projectFrom } from "@/components/project-page";
import { RecordTimeline } from "@/components/record-timeline";
import { RichText } from "@/components/rich-text";
import { readPendingProjectEdit } from "@/lib/hypercerts/pending-writes";
import type { RichText as RichTextValue } from "@/lib/rich-text";
import { mayEditAccount } from "@/lib/memberships";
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

async function ProjectAboutLive({
  project,
  uri,
}: {
  project: Awaited<ReturnType<typeof projectFrom>>["project"];
  uri: string;
}) {
  await connection();
  const canEdit = await mayEditAccount(project.authorDid);
  const pending = canEdit
    ? await readPendingProjectEdit(uri, {
        title: project.title,
        summary: project.summary,
        description: project.description,
      })
    : { edit: null };
  const description =
    pending.edit && pending.edit.description !== undefined
      ? pending.edit.description
      : project.description;
  return <AboutCard description={description} />;
}

async function Overview({ params }: Pick<PageProps<"/[actor]/project/[rkey]">, "params">) {
  const { project, uri, base } = await projectFrom(params);
  const slug = project.author.handle ?? project.author.did;
  const canonicalPath = `/${actorSegment(slug)}/project/${project.rkey}`;
  return (
    <div className="profile-overview">
      <JsonLd data={projectJsonLd(project, canonicalPath)} />
      <Suspense fallback={<AboutCard description={project.description} />}>
        <ProjectAboutLive project={project} uri={uri} />
      </Suspense>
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
