import type { ReactNode } from "react";

// Chrome-free centered layout for /sign-in and /sign-in/error: no sidebar,
// top bar, or footer competing with the single action.
export default function SignInLayout({ children }: { children: ReactNode }) {
  return (
    <main className="sign-in-shell">
      <div className="sign-in-card">{children}</div>
    </main>
  );
}
