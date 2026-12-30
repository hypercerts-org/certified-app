// The head of both settings pages, personal and group, so it is always clear
// whose settings these are: the account's picture, which settings they are
// ("Personal settings", "Group settings"), the account's name and its handle
// (and, for a group, the user's role in it), with the page's links at the end.

import { Avatar, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { ReactNode } from "react";
import { type ActorLike, toAvatarProps } from "@/components/accounts/actor";
import { PageTitle } from "@/components/ui/page-title";
import { getActorName } from "@/lib/format";

export function SettingsHeader({
  title,
  actor,
  note,
  actions,
}: {
  /** "Personal settings" or "Group settings". */
  title: string;
  /** The account whose settings these are. */
  actor: ActorLike;
  /** After the handle: the user's role in a group. */
  note?: string;
  actions?: ReactNode;
}) {
  // The handle, unless the name already is it (an account without a name).
  const handle =
    actor.handle && getActorName(actor) !== `@${actor.handle}` ? `@${actor.handle}` : null;
  const details = [handle, note].filter(Boolean).join(" · ");
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <Avatar {...toAvatarProps(actor)} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <PageTitle className="phone-compact-title">{title}</PageTitle>
          <div className="flex flex-col">
            <Text as="span" className="font-hc-medium" dir="auto">
              {getActorName(actor)}
            </Text>
            {details && (
              <Text as="span" size="body-sm" tone="muted">
                {details}
              </Text>
            )}
          </div>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A settings page's head on its way: the same picture, title and lines. */
export function SettingsHeaderSkeleton({ title }: { title: string }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <Skeleton variant="circle" className="min-h-16 min-w-16" />
        <div className="flex min-w-0 flex-col gap-1">
          <PageTitle className="phone-compact-title">{title}</PageTitle>
          <Skeleton variant="text" lines={2} className="w-56" />
        </div>
      </div>
    </header>
  );
}
