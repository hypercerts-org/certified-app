// A published record's actions on its page: Like, Share, Add to list, Copy
// Permanent ID for every visitor, plus Edit and Delete for whoever may change
// it (the account itself, or an organization's admins and owners).
import { unstable_rethrow } from "next/navigation";
import { RecordMenu } from "@/components/record-menu";
import { getActingAs } from "@/lib/acting-as";
import {
  getActorLikesForSubjects,
  getActorRepostsForSubjects,
  getLikeCounts,
  getRepostCounts,
} from "@/lib/hypercerts/queries";
import type { ListKind } from "@/lib/lists";
import { logError } from "@/lib/log";
import { mayEditAccount, mayPublishForAccount } from "@/lib/memberships";
import { workspaceHref } from "@/lib/routes";

/** Each kind of record this app handles: what it is called, its list kind, where its form is. */
const KINDS: Record<
  string,
  { what: string; listKind: ListKind["label"]; form: string; consequence?: string }
> = {
  "org.hypercerts.collection": {
    what: "project",
    listKind: "Projects",
    form: "edit-project",
  },
  "org.hypercerts.claim.activity": {
    what: "activity",
    listKind: "Activities",
    form: "edit-activity",
    consequence: "Projects that hold it no longer show it.",
  },
};

/** Static header actions while viewer state and like count stream in. */
export function RecordActionsFallback({
  uri,
  path,
  title,
  showRepost = true,
}: {
  uri: string;
  path: string;
  title: string;
  showRepost?: boolean;
}) {
  const [, , did, nsid, rkey] = uri.split("/");
  const kind = KINDS[nsid];
  if (!kind || !did || !rkey) return null;
  return (
    <RecordMenu
      uri={uri}
      path={path}
      what={kind.what}
      listKind={kind.listKind}
      title={title}
      actor={undefined}
      showRepost={showRepost}
      editHref={null}
      consequence={kind.consequence}
    />
  );
}

export async function RecordActions({
  uri,
  path,
  title,
  showRepost = true,
}: {
  uri: string;
  path: string;
  title: string;
  showRepost?: boolean;
}) {
  const [, , did, nsid, rkey] = uri.split("/");
  const kind = KINDS[nsid];
  if (!kind || !did || !rkey) return null;
  const safeReaction = <T,>(promise: Promise<T>, fallback: T, label: string) =>
    promise.catch((err) => {
      unstable_rethrow(err);
      logError(`[record-actions] ${label} failed`, err, { uri });
      return fallback;
    });

  const actorPromise = getActingAs();
  const actorLikesPromise = actorPromise.then((a) =>
    a
      ? safeReaction(getActorLikesForSubjects(a, [uri]), {}, "actor likes")
      : ({} as Record<string, string | null>),
  );
  const actorRepostsPromise = showRepost
    ? actorPromise.then((a) =>
        a
          ? safeReaction(getActorRepostsForSubjects(a, [uri]), {}, "actor reposts")
          : ({} as Record<string, string | null>),
      )
    : Promise.resolve({} as Record<string, string | null>);
  const [actor, canEdit, canPostUpdate, counts, repostCounts, actorLikes, actorReposts] =
    await Promise.all([
      actorPromise,
      mayEditAccount(did),
      mayPublishForAccount(did),
      safeReaction(getLikeCounts([uri]), {} as Record<string, number>, "like counts"),
      showRepost
        ? safeReaction(getRepostCounts([uri]), {} as Record<string, number>, "repost counts")
        : Promise.resolve({} as Record<string, number>),
      actorLikesPromise,
      actorRepostsPromise,
    ]);
  return (
    <RecordMenu
      uri={uri}
      path={path}
      what={kind.what}
      listKind={kind.listKind}
      title={title}
      actor={actor}
      likeCount={counts[uri] ?? 0}
      likeUri={actorLikes[uri] ?? null}
      showRepost={showRepost}
      repostCount={repostCounts[uri] ?? 0}
      repostUri={actorReposts[uri] ?? null}
      editHref={canEdit ? `${workspaceHref(did)}/projects/${kind.form}/${rkey}` : null}
      postUpdateRepo={canPostUpdate ? did : null}
      consequence={kind.consequence}
    />
  );
}
