// A published record's actions on its page: Like, Share, Add to list, Copy
// Permanent ID for every visitor, plus Edit and Delete for whoever may change
// it (the account itself, or an organization's admins and owners).

import { unstable_rethrow } from "next/navigation";
import { RecordMenu } from "@/components/records/record-menu";
import { getWorkspaceHref } from "@/lib/navigation/routes";
import { getDidFromUri } from "@/lib/records/at-uri";
import type { AtUri } from "@/lib/records/identifiers";
import type { ListKind } from "@/lib/records/lists";
import { NO_REACTIONS } from "@/lib/records/reactions";
import { getActingAs } from "@/server/auth/acting-as";
import { canEditAccount, canPublishForAccount } from "@/server/groups/memberships";
import { getReactions } from "@/server/hypercerts/queries";
import { logError } from "@/server/telemetry/log";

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
  uri: AtUri;
  path: string;
  title: string;
  showRepost?: boolean;
}) {
  const did = getDidFromUri(uri);
  const [, , , nsid, rkey] = uri.split("/");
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
  uri: AtUri;
  path: string;
  title: string;
  showRepost?: boolean;
}) {
  const did = getDidFromUri(uri);
  const [, , , nsid, rkey] = uri.split("/");
  const kind = KINDS[nsid];
  if (!kind || !did || !rkey) return null;
  const actorPromise = getActingAs();
  const [actor, canEdit, canPostUpdate, reactions] = await Promise.all([
    actorPromise,
    canEditAccount(did),
    canPublishForAccount(did),
    getReactions([uri], actorPromise)
      .then((byUri) => byUri[uri] ?? NO_REACTIONS)
      .catch((err) => {
        unstable_rethrow(err);
        logError("[record-actions] reactions failed", err, { uri });
        return NO_REACTIONS;
      }),
  ]);
  return (
    <RecordMenu
      uri={uri}
      path={path}
      what={kind.what}
      listKind={kind.listKind}
      title={title}
      actor={actor}
      reactions={reactions}
      showRepost={showRepost}
      editHref={canEdit ? `${getWorkspaceHref(did)}/projects/${kind.form}/${rkey}` : null}
      postUpdateRepo={canPostUpdate ? did : null}
      consequence={kind.consequence}
    />
  );
}
