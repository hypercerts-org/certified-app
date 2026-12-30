// The card that the sign-in pages share.

import type { HypercertsIcon } from "@hypercerts-org/ui-react/icons";
import type { ReactNode } from "react";
import { PageTitle } from "@/components/ui/page-title";

/**
 * Centered checkpoint card shared by /sign-in, /sign-in/error, and their
 * Suspense fallbacks so every state renders with identical structure and shape.
 */
export function SignInCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: HypercertsIcon;
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sign-in-card">
      <span className="sign-in-medallion" aria-hidden>
        <Icon size={20} strokeWidth={1.5} />
      </span>
      <div className="sign-in-header">
        <PageTitle>{title}</PageTitle>
        {description}
      </div>
      <div className="sign-in-action">{children}</div>
    </div>
  );
}
