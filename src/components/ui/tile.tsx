// A titled box for one piece of a page's side column.

import { Heading } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";

export function Tile({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="tile">
      <div className="tile-header">
        <Heading level={2} size="heading">
          {title}
        </Heading>
      </div>
      {children}
    </section>
  );
}
