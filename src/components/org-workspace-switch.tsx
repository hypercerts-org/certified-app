"use client";

// Client controls that switch the active "acting as" identity to an
// organization before opening its workspace/members pages, announcing the
// switch with a toast so the sidebar switcher and page stay in sync.

import { Button } from "@hypercerts-org/ui-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { IntentLink } from "@/components/intent-link";
import { useActAs } from "@/lib/use-act-as";

function useSwitchToOrg(did: string, name: string, onSwitched: () => void) {
  const actAs = useActAs();
  const toastId = useId();
  const [switching, setSwitching] = useState(false);

  const trigger = async () => {
    if (switching) return;
    setSwitching(true);
    toast.loading(`Switching to ${name}…`, { id: toastId });
    const switched = await actAs(did, name);
    setSwitching(false);
    if (!switched) {
      toast.dismiss(toastId);
      return;
    }
    toast(`Switched to ${name}`, { id: toastId });
    onSwitched();
  };

  return { switching, trigger };
}

/**
 * Navigates to an organization workspace route, switching to act as that
 * organization first (with a confirmation toast) when not already acting as it.
 */
export function OrgWorkspaceSwitchLink({
  did,
  name,
  href,
  actingAs,
  className,
  children,
}: {
  did: string;
  name: string;
  href: string;
  actingAs: boolean;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrg(did, name, () => router.push(href));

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
export function SwitchToOrgAction({ did, name }: { did: string; name: string }) {
  const router = useRouter();
  const { switching, trigger } = useSwitchToOrg(did, name, () => router.refresh());

  return (
    <Button variant="primary" loading={switching} onClick={() => void trigger()}>
      Switch to {name}
    </Button>
  );
}
