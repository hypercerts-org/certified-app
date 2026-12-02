"use client";

// Group settings → "Public membership": whether the group publishes a public
// record of each membership (the Certified Group Service writes them, in the
// group's own account). Admins and the owner change it; members see it.
// Saving either publishing option also adds the records members who joined
// before are missing, so admins are told when the member list shows some.

import { Button, ErrorMessage, Radio, Text } from "@hypercerts-org/ui-react";
import { useState } from "react";
import { toast } from "sonner";
import { EditableSettingsRow } from "@/components/settings/profile-media-row";
import * as groupActions from "@/lib/hypercerts/group-actions";
import {
  awardSyncNote,
  MEMBERSHIP_VISIBILITIES,
  type MembershipVisibility,
} from "@/lib/membership-visibility";

// The first two write the same records and ask members the same way: they
// differ only in what the group says it intends.
const OPTIONS: Record<MembershipVisibility, { label: string; description: string }> = {
  public: {
    label: "All members are public",
    description:
      "A public record for every member, who is asked to accept it. The group intends its members to be public.",
  },
  memberChoice: {
    label: "Members decide",
    description:
      'The same public record and the same request as "All members are public". The group leaves it to each member whether to show it.',
  },
  none: {
    label: "No new public records",
    description:
      "New members get no public record. Records already published stay, and memberships people accepted keep showing until they end or are erased.",
  },
};

const members = (n: number) => (n === 1 ? "1 member has" : `${n} members have`);

export function MembershipVisibilityRow({
  groupDid,
  initial,
  canChange,
  withoutRecord,
}: {
  groupDid: string;
  /** The setting as CGS has it; null when it couldn't be read. */
  initial: MembershipVisibility | null;
  canChange: boolean;
  /** Members without a public record, as of the last time the member list loaded. */
  withoutRecord: number;
}) {
  const [current, setCurrent] = useState(initial);
  const [draft, setDraft] = useState<MembershipVisibility>(initial ?? "public");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the last save set in motion, until the setting is edited again.
  const [note, setNote] = useState<string | null>(null);
  // Once saved, the count of members without a record is out of date until
  // the page reloads: CGS writes the records after it answers.
  const [saved, setSaved] = useState(false);

  // Saving the current value again adds the missing records (CGS reconciles).
  const save = async (value: MembershipVisibility) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await groupActions.setMembershipVisibility(groupDid, value).catch(() => ({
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
      setSaved(true);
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
      description={`${
        canChange
          ? "Whether the group publishes who its members are."
          : "Only admins and the owner can change this."
      } Members who joined before the group published records get theirs when an admin saves this setting.`}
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
      onSubmit={() => void save(draft)}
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
          {canChange && current !== "none" && withoutRecord > 0 && !saved && (
            <>
              <Text size="body-sm">
                {members(withoutRecord)} no public record yet, as of the last time the member list
                loaded.
              </Text>
              <div className="settings-inline-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={saving}
                  onClick={() => void save(current)}
                >
                  Add records
                </Button>
              </div>
            </>
          )}
          {!editing && error && <ErrorMessage live>{error}</ErrorMessage>}
        </>
      )}
    </EditableSettingsRow>
  );
}
