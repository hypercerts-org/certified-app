import { Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle, ArrowRight } from "@/components/icons";
import { PageTitle } from "@/components/page-title";
import { SignInButton } from "@/components/sign-in-button";
import type { SignInError } from "@/lib/auth/start-sign-in";
import { firstParam, returnPath } from "@/lib/validate";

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

async function Reason({ searchParams }: Pick<PageProps<"/sign-in/error">, "searchParams">) {
  const params = await searchParams;
  const reason = REASONS[firstParam(params.reason) as SignInError] ?? REASONS.failed;
  return (
    <>
      <span className="sign-in-medallion" aria-hidden>
        <AlertCircle size={20} strokeWidth={1.5} />
      </span>
      <div className="sign-in-header">
        <PageTitle>Couldn&apos;t sign in</PageTitle>
        <Text tone="muted">{reason}</Text>
      </div>
      <div className="sign-in-action">
        <SignInButton
          returnTo={returnPath(firstParam(params.returnTo))}
          size="lg"
          formClassName="sign-in-form"
          className="sign-in-submit"
        >
          Try again
          <ArrowRight size={16} aria-hidden />
        </SignInButton>
      </div>
    </>
  );
}

function ErrorFallback() {
  return (
    <>
      <span className="sign-in-medallion" aria-hidden>
        <AlertCircle size={20} strokeWidth={1.5} />
      </span>
      <div className="sign-in-header" aria-hidden>
        <PageTitle>Couldn&apos;t sign in</PageTitle>
      </div>
      <div className="sign-in-action" aria-hidden>
        <Skeleton variant="box" className="sign-in-skeleton-button" />
      </div>
    </>
  );
}

export default function SignInErrorPage(props: PageProps<"/sign-in/error">) {
  return (
    <Suspense fallback={<ErrorFallback />}>
      <Reason searchParams={props.searchParams} />
    </Suspense>
  );
}
