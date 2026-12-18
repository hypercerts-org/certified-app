import { Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, LogIn } from "@/components/icons";
import { PageTitle } from "@/components/page-title";
import { SignInButton } from "@/components/sign-in-button";
import { getUser } from "@/lib/auth/dal";
import { firstParam, returnPath } from "@/lib/validate";
import { signInDestination } from "./destination";

export const ensureStatic = "prefetch";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const returnTo = returnPath(firstParam(params.returnTo));
  if (await getUser()) redirect(returnTo);

  const { icon: Icon, title } = signInDestination(returnTo);

  return (
    <>
      <span className="sign-in-medallion" aria-hidden>
        <Icon size={20} strokeWidth={1.5} />
      </span>
      <div className="sign-in-header">
        <PageTitle>{title}</PageTitle>
        <Text tone="muted">Verify with email, Google, or Atmosphere.</Text>
      </div>
      <div className="sign-in-action">
        <SignInButton
          returnTo={returnTo}
          size="lg"
          formClassName="sign-in-form"
          className="sign-in-submit"
        >
          Continue to sign in
          <ArrowRight size={16} aria-hidden />
        </SignInButton>
        <Text size="body-sm" tone="muted" className="sign-in-hint">
          New to Certified? Create a free account on the next step.
        </Text>
      </div>
    </>
  );
}

function SignInFallback() {
  return (
    <>
      <span className="sign-in-medallion" aria-hidden>
        <LogIn size={20} strokeWidth={1.5} />
      </span>
      <div className="sign-in-header" aria-hidden>
        <PageTitle>Sign in to Certified</PageTitle>
        <Text tone="muted">Verify with email, Google, or Atmosphere.</Text>
      </div>
      <div className="sign-in-action" aria-hidden>
        <Skeleton variant="box" className="sign-in-skeleton-button" />
      </div>
    </>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <Suspense fallback={<SignInFallback />}>
      <SignIn searchParams={props.searchParams} />
    </Suspense>
  );
}
