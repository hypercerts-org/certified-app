// Every workspace page's frame, which says why when you can't open the
// workspace.

import { Suspense } from "react";
import { WorkspaceAccessNotice } from "@/components/workspace/workspace-access";

// Keep the App Shell static so default links never trigger runtime server
// renders; signed-in sidebar/nav links with `prefetch` still prefetch per user.
export const ensureStatic = "shell";

/**
 * A workspace: the open section, with workspace navigation in the desktop
 * sidebar (`>= 64rem`), tablet top bar (`48rem–63.99rem`), and phone floating
 * dock (`< 48rem`). The layout shows why a workspace can't be opened; each
 * page checks access itself via `getWorkspaceDid` and renders nothing without it.
 */
export default function WorkspaceLayout({ children, params }: LayoutProps<"/[actor]/workspace">) {
  return (
    <div className="workspace-layout">
      <div className="workspace-content">
        <Suspense>
          <WorkspaceAccessNotice params={params} />
        </Suspense>
        {children}
      </div>
    </div>
  );
}
