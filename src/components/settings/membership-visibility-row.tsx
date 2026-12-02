"use client";

// Group settings → "Public membership": whether the group publishes a public
// record of each membership (the Certified Group Service writes them, in the
// group's own account). Admins and the owner change it; members see it.

import { ErrorMessage, Radio, Text } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { toast } from "sonner";
import { EditableSettingsRow } from "@/components/settings/profile-media-row";
import * as groupActions from "@/lib/hypercerts/group-actions";
import {
  awardSyncNote,
  MEMBERSHIP_VISIBILITIES,
  type MembershipVisibility,
} from "@/lib/membership-visibility";

const OPTIONS: Record<MembershipVisibility, { label: string; description: string }> = {
  public: {
    label: "All members are public",
    description:
      "The group publishes a record for every member, and asks each one to show it on their profile.",
  },
  memberChoice: {
    label: "Members decide",
    description:
      "The same public record for every member. Each one decides whether to show it on their profile.",
  },
  none: {
    label: "No public members",
    description: "New members get no public record. Records already published stay.",
  },
};

export function MembershipVisibilityRow({
  groupDid,
  initial,
  canChange,
}: {
  groupDid: string;
  /** The setting as CGS has it; null when it couldn't be read. */
  initial: MembershipVisibility | null;
  canChange: boolean;
}) {
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState<MembershipVisibility>(initial ?? "public");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the last save set in motion, until the setting is edited again.
  const [note, setNote] = useState<string | null>(null);

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await groupActions.setMembershipVisibility(groupDid, draft).catch(() => ({
        ok: false as const,
        message: "We couldn't confirm whether the setting was saved. Reload to check.",
      }));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const sync = awardSyncNote(result.membershipVisibility, result.membershipAwards);
      setCurrent(result.membershipVisibility);
      setNote(sync);
      setEditing(false);
      // The toast is what's announced; the note stays in the row to read again.
      toast("Public membership saved", { description: sync });
    } finally {
      setSaving(false);
    }
  };

  return (
    <EditableSettingsRow
      label="Membership records"
      description={
        canChange
          ? "Whether the group publishes who its members are."
          : "Only admins and the owner can change this."
      }
      editing={editing}
      saving={saving}
      readOnly={!canChange || current === null}
      onEdit={() => {
        setDraft(current ?? "public");
        setError(null);
        setNote(null);
        setEditing(true);
      }}
      onCancel={() => setEditing(false)}
      onSubmit={() => void submit()}
      editor={
        <>
          <fieldset className="membership-visibility-options">
            <legend className="visually-hidden">Public membership</legend>
            {MEMBERSHIP_VISIBILITIES.map((value) => (
              <Radio
                key={value}
                name="membership-visibility"
                value={value}
                label={OPTIONS[value].label}
                description={OPTIONS[value].description}
                checked={draft === value}
                disabled={saving}
                onChange={() => setDraft(value)}
              />
            ))}
          </fieldset>
          {error && <ErrorMessage live>{error}</ErrorMessage>}
        </>
      }
    >
      {current === null ? (
        <Text tone="muted">This setting can&apos;t be loaded right now. Reload to try again.</Text>
      ) : (
        <>
          <div className="membership-visibility-value">
            <Text>{OPTIONS[current].label}</Text>
            <Text size="body-sm" tone="muted" className="settings-row-desc">
              {OPTIONS[current].description}
            </Text>
          </div>
          {note && <Text size="body-sm">{note}</Text>}
        </>
      )}
    </EditableSettingsRow>
  );
}
