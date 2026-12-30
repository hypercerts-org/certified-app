// /sign-in: asks you to sign in before opening the page you wanted.

import { Skeleton, Text } from "@hypercerts-org/ui-react";
import { ArrowRight, LogIn } from "@hypercerts-org/ui-react/icons";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInButton } from "@/components/accounts/sign-in-button";
import { getFirstParam, toReturnPath } from "@/lib/records/validate";
import { getUser } from "@/server/auth/dal";
import { getSignInDestination } from "./destination";
import { SignInCard } from "./sign-in-card";

export const ensureStatic = "prefetch";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const SUBTITLE = "Verify with email, Google, or Atmosphere.";
const HINT = "New to Certified? Create a free account on the next step.";

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const returnTo = toReturnPath(getFirstParam(params.returnTo));
  if (await getUser()) redirect(returnTo);

  const { icon, title } = getSignInDestination(returnTo);

  return (
    <SignInCard icon={icon} title={title} description={<Text tone="muted">{SUBTITLE}</Text>}>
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
        {HINT}
      </Text>
    </SignInCard>
  );
}

function SignInFallback() {
  return (
    <SignInCard
      icon={LogIn}
      title="Sign in to Certified"
      description={<Text tone="muted">{SUBTITLE}</Text>}
    >
      <Skeleton variant="box" className="sign-in-skeleton-button" />
      <Text size="body-sm" tone="muted" className="sign-in-hint">
        {HINT}
      </Text>
    </SignInCard>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <Suspense fallback={<SignInFallback />}>
      <SignIn searchParams={props.searchParams} />
    </Suspense>
  );
}
