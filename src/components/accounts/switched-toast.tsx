"use client";

// The toast shown after switching which identity you act as.

import { Avatar, Button, Text } from "@hypercerts-org/ui-react";
import { X } from "@hypercerts-org/ui-react/icons";
import { type ActorLike, ActorName, toAvatarProps } from "@/components/accounts/actor";
import { getActorName } from "@/lib/format";
import type { Did } from "@/lib/records/identifiers";

/** An identity you can act as: you, or an organization you belong to. */
export type SwitchIdentity = ActorLike & { did: Did };

/** Standard pop-up toast announced whenever the active "acting as" identity switches. */
export function SwitchedToast({
  identity,
  self,
  onDismiss,
  onWorkspace,
  onUndo,
}: {
  identity: SwitchIdentity;
  self: boolean;
  onDismiss: () => void;
  /** Omit when the user is already inside or navigating straight into that workspace. */
  onWorkspace?: () => void;
  onUndo: () => void;
}) {
  return (
    <div className="switch-toast">
      <div className="switch-toast-header">
        <Text as="span" tone="ink" className="switch-toast-title">
          Switched to <ActorName actor={identity} />
        </Text>
        <button
          type="button"
          className="switch-toast-close"
          aria-label="Dismiss"
          onClick={onDismiss}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="switch-toast-body">
        <Avatar {...toAvatarProps(identity)} />
        <Text as="span" size="body-sm">
          {self
            ? "You're now acting as yourself."
            : `You're now acting as ${getActorName(identity)}.`}
        </Text>
      </div>
      <div className="switch-toast-actions">
        {onWorkspace && (
          <Button size="sm" variant="primary" onClick={onWorkspace}>
            Go to workspace
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onUndo}>
          Undo
        </Button>
      </div>
    </div>
  );
}
