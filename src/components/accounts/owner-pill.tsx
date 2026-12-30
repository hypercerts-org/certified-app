// The small pill that names a project's owner on cards and in tables.

import { User, Users } from "@hypercerts-org/ui-react/icons";

/** Compact owner pill shared by Explore and Workspace project cards and tables. */
export function OwnerPill({
  label,
  isGroup,
  className,
}: {
  label: string;
  isGroup: boolean;
  className?: string;
}) {
  const Icon = isGroup ? Users : User;
  return (
    <span
      className={className ? `work-owner-pill ${className}` : "work-owner-pill"}
      data-group={isGroup || undefined}
    >
      <Icon size={12} strokeWidth={1.75} className="work-owner-pill-icon" aria-hidden />
      <span className="work-owner-pill-label" dir="auto">
        {label}
      </span>
    </span>
  );
}
