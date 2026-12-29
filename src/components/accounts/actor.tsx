// An account, wherever the app shows one. The pictures, links, rows and
// stacks are the toolkit's (Avatar, IdentityLink, IdentityRow, AvatarStack);
// this decides what of an account they show, so an account reads and looks
// the same everywhere: its profile name, else its handle, else its DID
// (getActorName); its picture, else the initials of that name; a square for an
// organization.
//
//   <Avatar {...toAvatarProps(actor)} size="sm" />
//   <IdentityLink {...toIdentityProps(actor)} href={getActorHref(actor)} />
//   <IdentityRow {...toIdentityProps(actor)} href={getActorHref(actor)} secondary="…" />
//   <AvatarStack avatars={actors.map(toAvatarProps)} total={count} />

import { getActorName } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";
import type { ActorCard } from "@/server/hypercerts/views";

/**
 * What these need of an account: an ActorCard, or as much of one as a caller
 * has. Without a DID it is someone named but without an account (an
 * activity's contributor given by name).
 */
export type ActorLike = Pick<ActorCard, "handle" | "displayName" | "avatarUrl"> & {
  did?: Did;
  isOrganization?: boolean;
};

const getAvatarShape = (actor: ActorLike): "circle" | "square" =>
  actor.isOrganization ? "square" : "circle";

/** An account as an `Avatar` (or an `AvatarStack` item): name, picture, shape. */
export function toAvatarProps(actor: ActorLike) {
  return { name: getActorName(actor), src: actor.avatarUrl, shape: getAvatarShape(actor) };
}

/** An account as an `IdentityLink` or `IdentityRow`: name, picture, shape. */
export function toIdentityProps(actor: ActorLike) {
  return {
    name: getActorName(actor),
    avatarSrc: actor.avatarUrl,
    avatarShape: getAvatarShape(actor),
  };
}

export function ActorName({ actor, className }: { actor: ActorLike; className?: string }) {
  return (
    <span dir="auto" className={className}>
      {getActorName(actor)}
    </span>
  );
}

/** "@handle", under the name: nothing when there is no handle or the name already is it. */
export function ActorHandle({ actor, className }: { actor: ActorLike; className?: string }) {
  if (!actor.handle || getActorName(actor) === `@${actor.handle}`) return null;
  return <span className={className}>@{actor.handle}</span>;
}
