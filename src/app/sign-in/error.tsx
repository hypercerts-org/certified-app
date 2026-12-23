"use client";

// Shown when the sign-in page itself fails.

import { ErrorView } from "@/components/ui/error-view";

export default function SignInError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} homeHref="/" />;
}
