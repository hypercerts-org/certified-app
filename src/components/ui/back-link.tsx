"use client";

// A link back to the previous page, or to a fallback when there is none.

import { ArrowLeft } from "@hypercerts-org/ui-react/icons";
import { useRouter } from "next/navigation";
import { IntentLink } from "@/components/ui/intent-link";

/**
 * Navigates back to the previous in-app page when available, falling back to
 * `fallbackHref` on direct loads, external referrers, or modified clicks.
 */
export function BackLink({
  fallbackHref,
  label = "Back",
}: {
  fallbackHref: string;
  label?: string;
}) {
  const router = useRouter();

  const canGoBackInApp = () => {
    if (typeof window === "undefined" || window.history.length <= 1 || !document.referrer) {
      return false;
    }
    try {
      return new URL(document.referrer).origin === window.location.origin;
    } catch {
      return false;
    }
  };

  return (
    <IntentLink
      href={fallbackHref}
      className="back-link"
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        if (canGoBackInApp()) {
          event.preventDefault();
          router.back();
        }
      }}
    >
      <ArrowLeft size={15} aria-hidden />
      <span>{label}</span>
    </IntentLink>
  );
}
