"use client";

// Client controls that switch the active "acting as" identity to an
// organization before opening its workspace/members pages, reusing the
// standard SwitchedToast pop-up from the account switcher.

import { Button } from "@hypercerts-org/ui-react";
import { useRouter } from "next/navigation";
import { type ReactNode, startTransition, useRef, useState } from "react";
import { toast } from "sonner";
import { SwitchedToast, type SwitchIdentity } from "@/components/accounts/switched-toast";
import { IntentLink } from "@/components/ui/intent-link";
import { useActAs } from "@/hooks/use-act-as";
import { getActorName } from "@/lib/format";
import { getActorHref, getWorkspaceHref, WORKSPACE_PATH } from "@/lib/navigation/routes";
import type { Did } from "@/lib/records/identifiers";
import { decodePathname } from "@/lib/records/validate";

function useSwitchToOrganization(
  organization: SwitchIdentity,
  {
    onSwitched,
    onUndone,
  }: {
    onSwitched?: () => void;
    onUndone: (previousDid: Did) => void;
  },
) {
  const actAs = useActAs();
  const activeToastRef = useRef<string | number | undefined>(undefined);
  const [switching, setSwitching] = useState(false);
  const label = getActorName(organization);

  const undo = (previousDid: Did) =>
    startTransition(async () => {
      // Fresh toast ID so Sonner doesn't merge into the dismissed custom `jsx` card.
      const undoId = toast.loading("Switching back…");
      activeToastRef.current = undoId;
      const reverted = await actAs(previousDid, "your previous account");
      if (!reverted) {
        toast.dismiss(undoId);
        return;
      }
      toast("Switched back", { id: undoId });
      onUndone(previousDid);
    });

  const trigger = () => {
    if (switching) return;
    setSwitching(true);
    if (activeToastRef.current !== undefined) {
      toast.dismiss(activeToastRef.current);
    }
    const toastId = toast.loading(`Switching to ${label}…`);
    activeToastRef.current = toastId;
    startTransition(async () => {
      const previousDid = await actAs(organization.did, label);
      setSwitching(false);
      if (!previousDid) {
        toast.dismiss(toastId);
        return;
      }
      toast.custom(
        (id) => (
          <SwitchedToast
            identity={organization}
            self={false}
            onDismiss={() => toast.dismiss(id)}
            onUndo={() => {
              toast.dismiss(id);
              undo(previousDid);
            }}
          />
        ),
        { id: toastId, duration: 10_000 },
      );
      onSwitched?.();
    });
  };

  return { switching, trigger };
}

/**
 * Navigates to an organization workspace route, switching to act as that
 * organization first (with the standard SwitchedToast) when not already acting as it.
 */
export function OrganizationWorkspaceSwitchLink({
  organization,
  href,
  actingAs,
  className,
  children,
}: {
  organization: SwitchIdentity;
  href: string;
  actingAs: boolean;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrganization(organization, {
    onSwitched: () => router.push(href),
    onUndone: () => {
      // Leave the org workspace if still inside it so Undo returns to the org profile
      // rather than stranding the viewer on a mismatched workspace or lock gate.
      const path = decodePathname(window.location.pathname);
      if (WORKSPACE_PATH.test(path)) {
        router.push(getActorHref(organization));
      }
    },
  });

  if (actingAs) {
    return (
      <IntentLink href={href} className={className}>
        {children}
      </IntentLink>
    );
  }

  return (
    <button
      type="button"
      className={className}
      disabled={switching}
      aria-busy={switching || undefined}
      onClick={trigger}
    >
      {children}
    </button>
  );
}

/** Primary button that switches the viewer to act as an organization in place. */
export function SwitchToOrganizationAction({ organization }: { organization: SwitchIdentity }) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrganization(organization, {
    onUndone: (previousDid) => {
      // Leave the org's gated Members/Activity page cleanly for the previous identity's workspace.
      const path = decodePathname(window.location.pathname);
      if (WORKSPACE_PATH.test(path)) {
        router.push(getWorkspaceHref(previousDid));
      }
    },
  });

  return (
    <Button variant="primary" loading={switching} onClick={trigger}>
      Switch to {getActorName(organization)}
    </Button>
  );
}
