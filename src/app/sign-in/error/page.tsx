// /sign-in/error: says why a sign-in failed, and offers another try.

import { Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInButton } from "@/components/accounts/sign-in-button";
import { AlertCircle, ArrowRight } from "@/components/icons";
import { firstParam, returnPath } from "@/lib/records/validate";
import { signInErrorReason } from "../destination";
import { SignInCard } from "../sign-in-card";

export const ensureStatic = "shell";

export const metadata: Metadata = { title: "Couldn't sign in", robots: { index: false } };

async function Reason({ searchParams }: Pick<PageProps<"/sign-in/error">, "searchParams">) {
  const params = await searchParams;
  const reason = signInErrorReason(firstParam(params.reason));
  return (
    <SignInCard
      icon={AlertCircle}
      title="Couldn't sign in"
      description={<Text tone="muted">{reason}</Text>}
    >
      <SignInButton
        returnTo={returnPath(firstParam(params.returnTo))}
        size="lg"
        formClassName="sign-in-form"
        className="sign-in-submit"
      >
        Try again
        <ArrowRight size={16} aria-hidden />
      </SignInButton>
    </SignInCard>
  );
}

function ErrorFallback() {
  return (
    <SignInCard
      icon={AlertCircle}
      title="Couldn't sign in"
      description={<Skeleton variant="line" />}
    >
      <Skeleton variant="box" className="sign-in-skeleton-button" />
    </SignInCard>
  );
}

export default function SignInErrorPage(props: PageProps<"/sign-in/error">) {
  return (
    <Suspense fallback={<ErrorFallback />}>
      <Reason searchParams={props.searchParams} />
    </Suspense>
  );
}
