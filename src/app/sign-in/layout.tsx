// The centered frame of the sign-in pages, without the site's navigation.

import type { ReactNode } from "react";

// Chrome-free centered shell for /sign-in and /sign-in/error. Pages render
// their own .sign-in-card so error.tsx can render ErrorView directly inside
// the shell without double-framing.
export default function SignInLayout({ children }: { children: ReactNode }) {
  return <main className="sign-in-shell">{children}</main>;
}
