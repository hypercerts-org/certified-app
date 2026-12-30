// The one empty state: icon, title, a line of text and at most one action.

import { EmptyState } from "@hypercerts-org/ui-react";
import type { HypercertsIcon } from "@hypercerts-org/ui-react/icons";
import type { ComponentProps } from "react";

type EmptyStateProps = ComponentProps<typeof EmptyState>;

/**
 * The app's one empty state: no frame, an icon (the one the section has in
 * the navigation), a title, a line saying what will show up here, and at
 * most one action. Never a bare box.
 */
export function Empty({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: HypercertsIcon;
  title: EmptyStateProps["title"];
  description?: EmptyStateProps["description"];
  action?: EmptyStateProps["action"];
}) {
  return (
    <EmptyState
      className="empty"
      icon={
        <span className="empty-medallion">
          <Icon size={32} strokeWidth={1.25} aria-hidden />
        </span>
      }
      title={title}
      description={description}
      action={action}
    />
  );
}
