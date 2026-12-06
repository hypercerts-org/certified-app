"use client";

// Workspace → Endorsements interactive controls: hiding/showing received
// endorsements on the profile, revoking given endorsements, and endorsing
// someone by handle, DID, or Certified profile link.

import { Button, Card, CharacterCount, Field, Textarea } from "@hypercerts-org/ui-react";
import { Plus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useOptimistic,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { ConfirmDialog, FormDialog } from "@/components/action-dialogs";
import { ActorPicker } from "@/components/actor-picker";
import { NewListDialog } from "@/components/list-dialogs";
import { useWorkspaceTabCounts } from "@/components/workspace-tab-counts";
import { ROW_ACTION, SECTION_ACTION } from "@/lib/button-roles";
import { respondToBadge } from "@/lib/hypercerts/badge-actions";
import * as endorsementActions from "@/lib/hypercerts/endorsement-actions";
import { workspaceHref } from "@/lib/routes";

/** Optimistic Hide from profile / Show on profile toggle for a received endorsement. */
export function EndorsementVisibilityButton({
  repo,
  awardUri,
  renderedHidden,
}: {
  repo: string;
  awardUri: string;
  renderedHidden: boolean;
}) {
  const router = useRouter();
  const tabCounts = useWorkspaceTabCounts();
  const [written, setWritten] = useState<{ hidden: boolean; over: boolean } | null>(null);
  const current = written && written.over === renderedHidden ? written.hidden : renderedHidden;
  const [hidden, setHidden] = useOptimistic(current);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    if (pending) return;
    const next = !hidden;
    const token = tabCounts.push(
      "Received",
      next ? { main: -1, hidden: 1 } : { main: 1, hidden: -1 },
    );
    startTransition(async () => {
      setHidden(next);
      const result = await respondToBadge(repo, {
        awardUri,
        response: next ? "rejected" : "accepted",
      }).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the change was saved. Reload to check.",
      }));
      if (!result.ok) {
        tabCounts.cancel(token);
        toast.error(result.message);
        return;
      }
      tabCounts.settle(token);
      startTransition(() =>
        setWritten(result.indexed ? null : { hidden: next, over: renderedHidden }),
      );
      toast(next ? "Endorsement hidden from profile" : "Endorsement shown on profile");
      router.refresh();
    });
  };

  return (
    <Button {...ROW_ACTION} disabled={pending} onClick={toggle}>
      {hidden ? "Show on profile" : "Hide from profile"}
    </Button>
  );
}

/** Tells the Given list that an endorsement was revoked, so its row goes at once. */
const RevokedContext = createContext<(awardUri: string) => void>(() => {});

/**
 * The Given tab's rows, each leaving as soon as its endorsement is revoked:
 * the index can take longer to drop it than the action waits, and the page
 * would otherwise show it until the index catches up. A revoked endorsement
 * can't come back under the same URI, so hiding it here is never wrong.
 */
export function GivenEndorsementRows({
  rows,
  empty,
}: {
  rows: { uri: string; row: ReactNode }[];
  empty: ReactNode;
}) {
  const [revoked, setRevoked] = useState<ReadonlySet<string>>(new Set());
  const shown = rows.filter((row) => !revoked.has(row.uri));
  if (shown.length === 0) return empty;
  return (
    <RevokedContext value={(uri) => setRevoked((before) => new Set(before).add(uri))}>
      <Card variant="panel" className="work-table-card">
        <div className="work-table-scroll">
          <table className="work-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="work-table-heading">Account</span>
                </th>
                <th scope="col">
                  <span className="work-table-heading">Lists</span>
                </th>
                <th scope="col" className="work-table-col-period">
                  <span className="work-table-heading work-table-heading-end">Date</span>
                </th>
                <th scope="col" className="work-table-col-action">
                  <span className="work-table-heading work-table-heading-end">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>{shown.map((row) => row.row)}</tbody>
          </table>
        </div>
      </Card>
    </RevokedContext>
  );
}

/** Revoke button + confirmation dialog for an endorsement the workspace account gave. */
export function RevokeEndorsementButton({
  repo,
  awardUri,
  subjectDid,
  subjectName,
}: {
  repo: string;
  awardUri: string;
  subjectDid: string;
  subjectName: string;
}) {
  const router = useRouter();
  const revoked = useContext(RevokedContext);
  const tabCounts = useWorkspaceTabCounts();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const confirm = () => {
    if (pending) return;
    const token = tabCounts.push("Given", { main: -1 });
    startTransition(async () => {
      const result = await endorsementActions
        .revokeEndorsement(repo, { awardUri, subjectDid })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm revoking the endorsement. Reload to check.",
        }));
      if (!result.ok) {
        tabCounts.cancel(token);
        toast.error(result.message);
        return;
      }
      tabCounts.settle(token);
      setConfirming(false);
      revoked(awardUri);
      toast("Endorsement revoked");
      router.refresh();
    });
  };

  return (
    <>
      <Button {...ROW_ACTION} onClick={() => setConfirming(true)}>
        Revoke
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Revoke endorsement?"
        description={`Your endorsement of ${subjectName} will be removed from their profile. You can endorse them again later.`}
        confirmLabel="Revoke endorsement"
        loading={pending}
        onConfirm={confirm}
      />
    </>
  );
}

/**
 * "Endorse someone": dialog to endorse an account by handle, DID, or profile
 * link, with optional note. Once sent, it opens the Given tab, where the new
 * endorsement shows.
 */
function EndorseSomeoneDialog({ repo }: { repo: string }) {
  const router = useRouter();
  const tabCounts = useWorkspaceTabCounts();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setTarget("");
    setNote("");
    setError(null);
  };

  const submit = async () => {
    if (submitting) return;
    if (!target.trim()) {
      setError("Enter a username, profile link, or Permanent ID.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await endorsementActions
        .endorseFromWorkspace(repo, {
          target: target.trim(),
          note: note.trim() || undefined,
        })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm the endorsement. Reload to check.",
        }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const token = tabCounts.push("Given", { main: 1 });
      tabCounts.settle(token);
      setOpen(false);
      reset();
      toast("Endorsement sent");
      router.push(`${workspaceHref(repo)}/endorsements/given`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        {...SECTION_ACTION}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <Plus size={16} aria-hidden />
        Endorse someone
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Endorse someone"
        description="Endorse an account you trust. It shows on their profile unless they hide it."
        submitLabel="Endorse"
        submitting={submitting}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field
          label="Account"
          description="Search by name or username, or paste a profile link or Permanent ID."
        >
          {(field) => (
            <ActorPicker
              {...field}
              value={target}
              onChange={setTarget}
              placeholder="@hypercerts.org or https://certified.app/maearth.com"
              required
            />
          )}
        </Field>
        <Field label="Note" description="Optional. Why you endorse this account.">
          {(field) => (
            <>
              <Textarea
                {...field}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
                rows={3}
                maxLength={500}
              />
              <CharacterCount value={note} max={500} />
            </>
          )}
        </Field>
      </FormDialog>
    </>
  );
}

/**
 * Top-right action for Workspace → Endorsements: "Create endorsement list" on
 * the Endorsement lists tab, and "Endorse someone" on Received / Given.
 */
export function EndorsementsHeaderAction({ repo }: { repo: string }) {
  const pathname = usePathname();
  if (pathname.endsWith("/endorsements/lists")) {
    return <NewListDialog repo={repo} fixedKind="Endorsements" />;
  }
  return <EndorseSomeoneDialog repo={repo} />;
}
