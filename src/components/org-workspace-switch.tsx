"use client";

// Client controls that switch the active "acting as" identity to an
// organization before opening its workspace/members pages, reusing the
// standard SwitchedToast pop-up from the account switcher.

import { Button } from "@hypercerts-org/ui-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { IntentLink } from "@/components/intent-link";
import { SwitchedToast, type SwitchIdentity } from "@/components/switched-toast";
import { nameOf } from "@/lib/format";
import { workspaceHref } from "@/lib/routes";
import { useActAs } from "@/lib/use-act-as";

function useSwitchToOrg(
  organization: SwitchIdentity,
  previousDid: string | null,
  onSwitched: () => void,
) {
  const router = useRouter();
  const actAs = useActAs();
  const toastId = useId();
  const [switching, setSwitching] = useState(false);
  const label = nameOf(organization);

  const undo = async () => {
    if (!previousDid) return;
    toast.loading("Switching back…", { id: toastId });
    const reverted = await actAs(previousDid, "your previous account");
    if (!reverted) {
      toast.dismiss(toastId);
      return;
    }
    toast("Switched back", { id: toastId });
    router.refresh();
  };

  const trigger = async () => {
    if (switching) return;
    setSwitching(true);
    toast.loading(`Switching to ${label}…`, { id: toastId });
    const switched = await actAs(organization.did, label);
    setSwitching(false);
    if (!switched) {
      toast.dismiss(toastId);
      return;
    }
    toast.custom(
      (id) => (
        <SwitchedToast
          identity={organization}
          self={false}
          onDismiss={() => toast.dismiss(id)}
          onWorkspace={() => {
            toast.dismiss(id);
            router.push(workspaceHref(organization.did));
          }}
          onUndo={() => {
            toast.dismiss(id);
            void undo();
          }}
        />
      ),
      { id: toastId, duration: 10_000 },
    );
    onSwitched();
  };

  return { switching, trigger };
}

/**
 * Navigates to an organization workspace route, switching to act as that
 * organization first (with the standard SwitchedToast) when not already acting as it.
 */
export function OrgWorkspaceSwitchLink({
  organization,
  previousDid,
  href,
  actingAs,
  className,
  children,
}: {
  organization: SwitchIdentity;
  previousDid: string | null;
  href: string;
  actingAs: boolean;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrg(organization, previousDid, () => router.push(href));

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
      onClick={() => void trigger()}
    >
      {children}
    </button>
  );
}

/** Primary button that switches the viewer to act as an organization in place. */
export function SwitchToOrgAction({
  organization,
  previousDid,
}: {
  organization: SwitchIdentity;
  previousDid: string | null;
}) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrg(organization, previousDid, () => router.refresh());

  return (
    <Button variant="primary" loading={switching} onClick={() => void trigger()}>
      Switch to {nameOf(organization)}
    </Button>
  );
}
