// Layout pieces for settings pages: sections, groups, rows and their actions.

import { Heading, Skeleton, Text } from "@hypercerts-org/ui-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { getSkeletonKeys } from "@/components/records/cards";

/** Full-width settings sub-page wrapper. */
export function SettingsSection({
  description,
  children,
}: {
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      {description && (
        <Text tone="muted" className="measure">
          {description}
        </Text>
      )}
      <div className="flex flex-col gap-10">{children}</div>
    </div>
  );
}

/** A titled group of hairline-separated settings rows (e.g. "Details", "Organization details"). */
export function SettingsGroup({
  id,
  title,
  description,
  action,
  children,
}: {
  id?: string;
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section id={id} className="flex flex-col gap-3" aria-labelledby={title ? titleId : undefined}>
      {title && (
        <div className="flex flex-wrap items-end justify-between gap-3 border-line border-b pb-3">
          <div className="section-heading">
            <Heading level={2} size="heading" id={titleId}>
              {title}
            </Heading>
            {description && (
              <Text size="body-sm" tone="muted" className="measure">
                {description}
              </Text>
            )}
          </div>
          {action}
        </div>
      )}
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

// A row and its loading placeholder share these. The label takes a line of its
// own on a phone, above the value and the actions.
const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 border-line border-b py-5 last:border-b-0 md:grid-cols-[16rem_minmax(0,1fr)_minmax(5rem,auto)] md:gap-x-8";
const ROW_LABEL = "col-span-full flex flex-col gap-1 md:col-span-1";
const ROW_VALUE = "flex min-w-0 flex-col gap-3";
const ROW_ACTIONS = "flex flex-wrap items-center justify-end gap-4";

/**
 * Full-width 3-column editorial settings row separated by hairlines:
 *   Left   — label + optional 1-line description
 *   Middle — current value or expanded inline editor
 *   Right  — quiet right-aligned text action(s) ("Edit", "Delete  Upload", etc.)
 */
export function SettingsRow({
  id,
  label,
  description,
  actions,
  children,
}: {
  id?: string;
  label: string;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div id={id} className={ROW}>
      <div className={ROW_LABEL}>
        <Text as="span" tone="ink" className="font-hc-medium">
          {label}
        </Text>
        {description && (
          <Text size="body-sm" tone="muted">
            {description}
          </Text>
        )}
      </div>
      <div className={ROW_VALUE}>{children}</div>
      {actions !== undefined && <div className={ROW_ACTIONS}>{actions}</div>}
    </div>
  );
}

const ACTION_TONE = {
  default: "text-ink underline decoration-line-strong hover:decoration-current",
  muted: "text-muted hover:text-ink hover:underline hover:decoration-line-strong",
  danger: "text-danger underline decoration-danger-line hover:decoration-current",
};

/** Quiet underlined text action for the right column of a `SettingsRow`. */
export function SettingsAction({
  tone = "default",
  type = "button",
  ...rest
}: { tone?: keyof typeof ACTION_TONE } & Omit<ComponentProps<"button">, "className">) {
  return (
    <button
      type={type}
      className={`cursor-pointer font-hc-medium text-hc-body underline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11 ${ACTION_TONE[tone]}`}
      {...rest}
    />
  );
}

/** Row-shaped loading placeholders matching `SettingsRow` geometry. */
export function SettingsRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col" aria-hidden>
      {getSkeletonKeys(rows).map((slot) => (
        <div key={slot} className={ROW}>
          <div className={ROW_LABEL}>
            <Skeleton variant="line" className="skeleton-label" />
            <Skeleton variant="line" className="skeleton-meta" />
          </div>
          <div className={ROW_VALUE}>
            <Skeleton variant="line" className="skeleton-heading" />
          </div>
          <div className={ROW_ACTIONS}>
            <Skeleton variant="line" className="skeleton-label" />
          </div>
        </div>
      ))}
    </div>
  );
}
