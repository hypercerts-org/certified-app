import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-title";
import { SignInButton } from "@/components/sign-in-button";
import type { SignInError } from "@/lib/auth/start-sign-in";
import { returnPath } from "@/lib/validate";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Couldn't sign in", robots: { index: false } };

// Why a sign-in failed, as plainly as the 404 page. Failures on our side are
// logged where they happen ("[auth] …"), so there is nothing to report here.
const REASONS: Record<SignInError, string> = {
  denied: "Sign-in was cancelled.",
  failed: "Sign-in didn't complete. Please try again.",
  unavailable: "Sign-in is unavailable right now. Please try again in a moment.",
  busy: "Too many sign-in attempts. Please wait a minute and try again.",
  handle: "There's no account with that username. Check the spelling and try again.",
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function Reason({ searchParams }: Pick<PageProps<"/sign-in/error">, "searchParams">) {
  const params = await searchParams;
  const reason = REASONS[first(params.reason) as SignInError] ?? REASONS.failed;
  return (
    <>
      <PageHeader title="Couldn't sign in" description={reason} />
      <div>
        <SignInButton returnTo={returnPath(first(params.returnTo))} variant="secondary">
          Try again
        </SignInButton>
      </div>
    </>
  );
}

export default function SignInErrorPage(props: PageProps<"/sign-in/error">) {
  return (
    <div className="page">
      <Suspense>
        <Reason searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
