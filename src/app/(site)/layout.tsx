// The site's frame around every page but the landing and sign-in pages: sidebar
// or top bar, and footer.

import { Container } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { SidebarToggleButton } from "@/components/layout/sidebar-toggle";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";

// From 64rem the sidebar is the navigation, on the left; narrower, the sticky
// frosted top bar (and on phones the floating bottom dock). Both render, and
// CSS shows the one that fits, so the layout never waits for script.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <AppSidebar />
      <div className="app-body">
        <SiteHeader />
        <div className="site-main-wrap">
          <div className="sidebar-toggle-rail">
            <SidebarToggleButton />
          </div>
          <main className="site-main">
            <Container className="site-main-inner">{children}</Container>
          </main>
        </div>
        <SiteFooter />
      </div>
    </div>
  );
}
