// A page's title, and its header with an intro and actions.

import { Heading, Text } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";
import { PhoneHeaderAction } from "@/components/layout/phone-header-action";

/**
 * A page's title: its one h1, at the page-title size (display-2). Every
 * heading below it, a section's or a box's, is "heading".
 */
export function PageTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Heading level={1} size="display-2" className={className}>
      {children}
    </Heading>
  );
}

/**
 * A page's header: its title, an intro line under it (muted, close to the
 * title: --rhythm-title), and actions on the right. Set `compactOnPhone` on
 * pages whose title already sits in the phone top bar; any `actions` move into
 * the phone top bar's right slot automatically on `< 48rem`.
 */
export function PageHeader({
  title,
  description,
  actions,
  compactOnPhone = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  compactOnPhone?: boolean;
}) {
  const className = compactOnPhone
    ? description
      ? "page-header page-header--phone-compact"
      : "page-header page-header--phone-compact page-header--phone-title-only"
    : "page-header";
  return (
    <>
      <header className={className}>
        <div className="page-header-text">
          <PageTitle>{title}</PageTitle>
          {description && <Text tone="muted">{description}</Text>}
        </div>
        {actions && (compactOnPhone ? <div className="desktop-only">{actions}</div> : actions)}
      </header>
      {compactOnPhone && actions && <PhoneHeaderAction>{actions}</PhoneHeaderAction>}
    </>
  );
}
