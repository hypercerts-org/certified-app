// A workspace section's title.

import type { ReactNode } from "react";
import { PageTitle } from "@/components/ui/page-title";

/**
 * A workspace section's one semantic `<h1>`. On phones (`< 48rem`), the top
 * bar shows the section title visually while this heading stays in the
 * accessibility tree (`.workspace-title--section`).
 */
export function WorkspaceTitle({ children }: { children: ReactNode }) {
  return <PageTitle className="workspace-title workspace-title--section">{children}</PageTitle>;
}
