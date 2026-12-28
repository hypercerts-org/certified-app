"use client";

// Writing a comment on a project, activity or post.

import { Button, CharacterCount } from "@hypercerts-org/ui-react";
import { postComment } from "@/actions/comment";
import { useActionForm } from "@/components/forms/use-action-form";
import { type CommentItem, commentDraftProblem, MAX_COMMENT_LENGTH } from "@/lib/records/comments";

export default function CommentComposer({
  repo,
  subject,
  onPosted,
}: {
  repo: string;
  subject: string;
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
              commentDraftProblem(value) === "too-long"
                ? `Comments can be at most ${MAX_COMMENT_LENGTH} characters.`
                : undefined,
            // Only once sent: it is no mistake to leave the box empty.
            onSubmit: ({ value }) => (value.trim() ? undefined : "Write a comment first."),
          }}
        >
          {(field) => (
            <field.TextField aria-label="Add a comment" placeholder="Add a comment…" rows={2} />
          )}
        </form.AppField>
        <form.Subscribe selector={({ values, isSubmitting }) => ({ ...values, isSubmitting })}>
          {({ text, isSubmitting }) => (
            <div className="comment-composer-bar">
              <CharacterCount value={text} max={MAX_COMMENT_LENGTH} />
              <Button type="submit" variant="primary" size="sm" loading={isSubmitting}>
                Comment
              </Button>
            </div>
          )}
        </form.Subscribe>
        <form.FormError />
      </form.Form>
    </form.AppForm>
  );
}
