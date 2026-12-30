"use client";

// Evaluations authored by an account, newest first, with Load more and an
// owner-only Delete confirmation dialog.

import { Menu, MenuButton, MenuContent, MenuItem, MenuTrigger } from "@hypercerts-org/ui-react";
import { Evaluation as EvaluationIcon, Trash } from "@hypercerts-org/ui-react/icons";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import * as evaluationActions from "@/actions/evaluation";
import { Name, PageLink, Post } from "@/components/feed/profile-feed";
import { PostShareButton } from "@/components/profile/profile-actions";
import { EvaluationBody } from "@/components/records/record-context";
import { PostReactions, ReactionScope } from "@/components/social/reaction-button";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { Empty } from "@/components/ui/empty";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { useCursorPages } from "@/hooks/use-cursor-pages";
import { getActorHref } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { isAtUri } from "@/lib/records/validate";
import type { ProfileEvaluation } from "@/server/hypercerts/queries";
import type { Page } from "@/server/hypercerts/views";

const getEvaluationKey = (item: ProfileEvaluation) => item.uri;
const MAX_SUBJECT_URIS = 20;
const isRecordHref = (href: string) => /\/(project|activity)\//.test(href);

export function EvaluationsList({
  actorDid,
  initial,
  canDelete,
}: {
  actorDid: Did;
  initial: Page<ProfileEvaluation>;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [deletedUris, setDeletedUris] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<ProfileEvaluation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const pageUrl = useCallback(
    (cursor: string) => `/api/evaluations?${new URLSearchParams({ actor: actorDid, cursor })}`,
    [actorDid],
  );
  const { items, hasMore, loading, error, loadMore } = useCursorPages(
    initial,
    pageUrl,
    getEvaluationKey,
  );

  const visible = useMemo(
    () => items.filter((item) => !deletedUris.has(item.uri)),
    [items, deletedUris],
  );
  const reactionSubjects = useMemo(() => visible.map((item) => item.uri), [visible]);

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    const subjectUris = [...new Set(target.subjects.filter(isAtUri))].slice(0, MAX_SUBJECT_URIS);
    setDeleteError(null);
    setDeleting(true);
    try {
      const result = await evaluationActions
        .deleteEvaluation({
          uri: target.uri,
          ...(subjectUris.length > 0 ? { subjectUris } : {}),
        })
        .catch(() => ({
          ok: false as const,
          reason: "unknown" as const,
          message: "We couldn't confirm whether the evaluation was deleted. Reload to check.",
        }));
      if (!result.ok) {
        if (result.reason === "unknown") {
          setDeleteTarget(null);
          setDeleteError(null);
          toast.error(result.message);
        } else {
          setDeleteError(result.message);
        }
        return;
      }
      setDeletedUris((prev) => {
        const next = new Set(prev);
        next.add(target.uri);
        return next;
      });
      setDeleteTarget(null);
      setDeleteError(null);
      toast(
        result.indexed
          ? "Evaluation deleted"
          : "Evaluation deleted — it may take a moment to clear",
      );
      router.refresh();
    } finally {
      setDeleting(false);
    }
  };

  if (visible.length === 0 && !hasMore) {
    return <Empty icon={EvaluationIcon} title="No evaluations yet" />;
  }

  return (
    <>
      <ReactionScope subjects={reactionSubjects}>
        <div className="stack">
          <ul className="post-feed">
            {visible.map((evaluation) => {
              const sharePath =
                evaluation.subject && isRecordHref(evaluation.subject.href)
                  ? evaluation.subject.href
                  : `${getActorHref(evaluation.author)}/evaluations`;
              const shareTitle = evaluation.subject
                ? `Evaluation of ${evaluation.subject.title}`
                : "Evaluation";
              return (
                <Post
                  key={evaluation.uri}
                  provenance={{ tone: "ochre", label: "Evaluation" }}
                  who={evaluation.author}
                  line={
                    <>
                      <Name actor={evaluation.author} /> evaluated{" "}
                      {evaluation.subject ? <PageLink link={evaluation.subject} /> : "a record"}
                    </>
                  }
                  dateLabel={evaluation.dateLabel}
                  headAction={
                    canDelete ? (
                      <Menu>
                        <MenuTrigger asChild>
                          <MenuButton
                            label={
                              evaluation.subject
                                ? `More actions for evaluation of ${evaluation.subject.title}`
                                : "More actions for evaluation"
                            }
                            tooltip="More actions"
                            size="sm"
                          />
                        </MenuTrigger>
                        <MenuContent label="Evaluation actions" align="end">
                          <MenuItem
                            destructive
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(evaluation);
                            }}
                          >
                            <Trash size={16} aria-hidden />
                            Delete evaluation
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    ) : undefined
                  }
                  body={<EvaluationBody evaluation={evaluation} />}
                  actions={
                    <>
                      <PostReactions subject={evaluation.uri} />
                      <PostShareButton path={sharePath} title={shareTitle} what="Link" />
                    </>
                  }
                />
              );
            })}
          </ul>
          <LoadMoreFooter error={error} hasMore={hasMore} loading={loading} onLoadMore={loadMore} />
        </div>
      </ReactionScope>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title="Delete this evaluation?"
        description={
          deleteTarget?.subject
            ? `This evaluation of “${deleteTarget.subject.title}” will be removed from its account's repository. This can't be undone.`
            : "This evaluation will be removed from its account's repository. This can't be undone."
        }
        confirmLabel="Delete evaluation"
        loading={deleting}
        error={deleteError}
        onConfirm={() => void handleDelete()}
      />
    </>
  );
}
