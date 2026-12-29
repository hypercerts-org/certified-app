"use client";

// Workspace → Endorsements interactive controls: hiding/showing received
// endorsements on the profile, revoking given endorsements, and endorsing
// someone by handle, DID, or Certified profile link.

import { Button, Card, Table } from "@hypercerts-org/ui-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useOptimistic,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { respondToBadge } from "@/actions/badge";
import * as endorsementActions from "@/actions/endorsement";
import { useFormDialog } from "@/components/forms/use-form-dialog";
import { ResponsiveSectionAction } from "@/components/layout/phone-header-action";
import { NewListDialog } from "@/components/lists/list-dialogs";
import { ConfirmDialog } from "@/components/ui/action-dialogs";
import { ROW_ACTION } from "@/components/ui/button-roles";
import type { AtUri, Did } from "@/lib/records/identifiers";

const EndorseSomeoneForm = dynamic(
  () => import("./endorse-someone-form").then((m) => m.EndorseSomeoneForm),
  { ssr: false },
);

/** Optimistic Hide from profile / Show on profile toggle for a received endorsement. */
export function EndorsementVisibilityButton({
  repo,
  awardUri,
  renderedHidden,
}: {
  repo: Did;
  awardUri: AtUri;
  renderedHidden: boolean;
}) {
  const [written, setWritten] = useState<{ hidden: boolean; over: boolean } | null>(null);
  const current = written && written.over === renderedHidden ? written.hidden : renderedHidden;
  const [hidden, setHidden] = useOptimistic(current);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    if (pending) return;
    const next = !hidden;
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
        toast.error(result.message);
        return;
      }
      startTransition(() =>
        setWritten(result.indexed ? null : { hidden: next, over: renderedHidden }),
      );
      toast(next ? "Endorsement hidden from profile" : "Endorsement shown on profile");
    });
  };

  return (
    <Button {...ROW_ACTION} disabled={pending} onClick={toggle}>
      {hidden ? "Show on profile" : "Hide from profile"}
    </Button>
  );
}

/** Tells the Given list that an endorsement was revoked, so its row goes at once. */
const RevokedContext = createContext<(awardUri: AtUri) => void>(() => {});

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
  rows: { uri: AtUri; row: ReactNode }[];
  empty: ReactNode;
}) {
  const [revoked, setRevoked] = useState<ReadonlySet<string>>(new Set());
  const shown = rows.filter((row) => !revoked.has(row.uri));
  if (shown.length === 0) return empty;
  return (
    <RevokedContext value={(uri) => setRevoked((before) => new Set(before).add(uri))}>
      <Card variant="panel" className="work-table-card">
        <Table
          caption="Given endorsements"
          containerClassName="work-table-scroll"
          className="work-table"
        >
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
        </Table>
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
  repo: Did;
  awardUri: AtUri;
  subjectDid: Did;
  subjectName: string;
}) {
  const revoked = useContext(RevokedContext);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const confirm = () => {
    if (pending) return;
    startTransition(async () => {
      const result = await endorsementActions
        .revokeEndorsement(repo, { awardUri, subjectDid })
        .catch(() => ({
          ok: false as const,
          message: "We couldn't confirm revoking the endorsement. Reload to check.",
        }));
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setConfirming(false);
      revoked(awardUri);
      toast("Endorsement revoked");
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

/** "Endorse someone": the form loads when it is opened. */
function EndorseSomeoneDialog({ repo }: { repo: Did }) {
  const { opened, show, dialog } = useFormDialog();
  return (
    <>
      <ResponsiveSectionAction label="Endorse someone" phoneLabel="Endorse" onClick={show} />
      {opened && <EndorseSomeoneForm repo={repo} {...dialog} />}
    </>
  );
}

/**
 * Top-right action for Workspace → Endorsements: "Create endorsement list" on
 * the Endorsement lists tab, and "Endorse someone" on Received / Given.
 */
export function EndorsementsHeaderAction({ repo }: { repo: Did }) {
  const pathname = usePathname();
  if (pathname.endsWith("/endorsements/lists")) {
    return <NewListDialog repo={repo} fixedKind="Endorsements" />;
  }
  return <EndorseSomeoneDialog repo={repo} />;
}
