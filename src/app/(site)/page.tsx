// `/`: sends you to your workspace or the landing page when the proxy
// (src/proxy.ts) couldn't.

import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getUser } from "@/server/auth/dal";

export const ensureStatic = "shell";

// `/`, normally redirected by src/proxy.ts before it renders; this is the
// fallback when the proxy can't reach the session store. Signed in, your
// workspace (the one you act as); otherwise the landing page.
async function ToStart(): Promise<never> {
  redirect((await getUser()) ? "/workspace" : "/welcome");
}

export default function Home() {
  return (
    <Suspense fallback={null}>
      <ToStart />
    </Suspense>
  );
}
