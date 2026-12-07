import { Folder } from "lucide-react";
import { Empty } from "@/components/empty";
import { listProjectsPage } from "@/lib/hypercerts/queries";
import { ProjectCardsSkeleton, ProjectCardView } from "./cards";
import { Tile } from "./tile";

// Profile tiles. Each tile fetches its own data, so a page can show, hide or
// reorder tiles without the others knowing. That is the separability the
// product definition asks for, at its simplest. Pages place them in a
// <TileSlot>, so a slow or failing tile never holds up the others.

export async function ProjectsTile({ did }: { did: string }) {
  const page = await listProjectsPage({ author: did, limit: 50 });
  return (
    <Tile title="Projects">
      {page.items.length === 0 ? (
        <Empty icon={Folder} title="No projects yet" />
      ) : (
        <ul className="card-gallery">
          {page.items.map((project) => (
            <ProjectCardView key={project.uri} project={project} />
          ))}
        </ul>
      )}
    </Tile>
  );
}

export function ProjectsTileSkeleton() {
  return (
    <Tile title="Projects">
      <ProjectCardsSkeleton />
    </Tile>
  );
}
