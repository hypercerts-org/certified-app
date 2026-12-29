"use client";

// Writing a comment on a project, activity or post.

import { CharacterCount } from "@hypercerts-org/ui-react";
import { postComment } from "@/actions/comment";
import { useActionForm } from "@/components/forms/use-action-form";
import { createRequiredRule } from "@/lib/forms/form-rules";
import {
  type CommentItem,
  getCommentDraftProblem,
  MAX_COMMENT_LENGTH,
} from "@/lib/records/comments";
import type { AtUri, Did } from "@/lib/records/identifiers";

export default function CommentComposer({
  repo,
  subject,
  onPosted,
}: {
  repo: Did;
  subject: AtUri;
  onPosted: (comment: CommentItem) => void;
}) {
  const form = useActionForm({
    defaultValues: { text: "" },
    action: ({ text }) => postComment({ repo, subject, text }),
    onDone: ({ comment }: { ok: true; comment: CommentItem }) => onPosted(comment),
    lost: "We couldn't confirm whether the comment was posted. Reload to check.",
  });
  return (
    <form.AppForm>
      <form.Form className="comment-composer">
        <form.AppField
          name="text"
          validators={{
            onDynamic: ({ value }) =>
              getCommentDraftProblem(value) === "too-long"
                ? `Comments can be at most ${MAX_COMMENT_LENGTH} characters.`
                : undefined,
            // Only once sent: it is no mistake to leave the box empty.
            onSubmit: createRequiredRule("Write a comment first."),
          }}
        >
          {(field) => (
            <field.TextField aria-label="Add a comment" placeholder="Add a comment…" rows={2} />
          )}
        </form.AppField>
        <div className="comment-composer-bar">
          <form.Subscribe selector={(state) => state.values.text}>
            {(text) => <CharacterCount value={text} max={MAX_COMMENT_LENGTH} />}
          </form.Subscribe>
          <form.SubmitButton size="sm">Comment</form.SubmitButton>
        </div>
        <form.FormError />
      </form.Form>
    </form.AppForm>
  );
}
