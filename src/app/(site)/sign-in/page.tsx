import { l } from "@atproto/lex";
import { Banner, Button, Skeleton, Text } from "@hypercerts-org/ui-react";
import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageTitle } from "@/components/page-title";
import { SignInButton } from "@/components/sign-in-button";
import { HypercertsMark } from "@/components/wordmark";
import { APPS } from "@/lib/apps";
import { getUser } from "@/lib/auth/dal";
import type { SignInError } from "@/lib/auth/start-sign-in";
import { returnPath } from "@/lib/validate";

export const ensureStatic = "prefetch";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const FEATURED_APPS = APPS.filter((app) => app.featuredOnLanding);

const ERRORS: Record<SignInError, string> = {
  denied: "Sign-in was cancelled.",
  failed: "Sign-in didn't complete. Please try again.",
  unavailable: "Sign-in is unavailable right now. Please try again shortly.",
  busy: "Too many sign-in attempts. Please wait a minute and try again.",
  handle: "We couldn't find an account for that handle. Check the spelling and try again.",
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function titleFor(returnTo: string): string {
  if (returnTo.startsWith("/feed")) return "Sign in to see your feed";
  if (returnTo.startsWith("/workspace")) return "Sign in to open your workspace";
  if (returnTo.startsWith("/settings")) return "Sign in to manage settings";
  return "Sign in or create an account";
}

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const returnTo = returnPath(first(params.returnTo));
  if (await getUser()) redirect(returnTo);
  const error = ERRORS[first(params.error) as SignInError];
  const handle = first(params.handle);

  if (!error && handle && l.isHandleString(handle)) {
    return (
      <form method="post" action="/oauth/handle-login" className="stack">
        <PageTitle>Continue as @{handle}</PageTitle>
        <Text tone="muted" className="sign-in-folio-note">
          Continue signing in as @{handle} on its account server.
        </Text>
        <input type="hidden" name="handle" value={handle} />
        <div>
          <Button type="submit" variant="primary" size="sm">
            Continue as @{handle}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="stack">
      <PageTitle>{titleFor(returnTo)}</PageTitle>
      <Text tone="muted" className="sign-in-folio-note">
        Sign in with an email code, Google, or a Bluesky handle. Already used Ma Earth, GainForest,
        or Silvi? Use the same email or Google account — your profile, projects, and funding records
        are already here.
      </Text>
      {error && <Banner tone="danger">{error}</Banner>}
      <SignInButton returnTo={returnTo}>Continue with email, Google, or Bluesky</SignInButton>
      <Text size="body-sm" tone="muted" className="sign-in-folio-note">
        New to Certified? You&apos;ll create a free personal or organization account on the next
        step.
      </Text>
    </div>
  );
}

function SignInFallback() {
  return (
    <div className="stack" aria-hidden>
      <PageTitle>Sign in or create an account</PageTitle>
      <Skeleton variant="box" className="skeleton-button" />
    </div>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <div className="page sign-in-page">
      <div className="sign-in-folio">
        <div className="sign-in-folio-art" aria-hidden>
          {/* biome-ignore lint/performance/noImgElement: decorative local SVG seal */}
          <img src="/assets/guilloche_01.svg" alt="" className="guilloche-plate-img" />
        </div>
        <div className="sign-in-folio-head">
          <span className="sign-in-folio-eyebrow">Certified · Open impact accounts</span>
          <span className="sign-in-folio-dots" aria-hidden>
            <span className="semantic-dot" data-tone="pine" />
            <span className="semantic-dot" data-tone="terracotta" />
            <span className="semantic-dot" data-tone="ochre" />
            <span className="semantic-dot" data-tone="indigo" />
          </span>
        </div>
        <div className="sign-in-folio-body">
          <Suspense fallback={<SignInFallback />}>
            <SignIn searchParams={props.searchParams} />
          </Suspense>
        </div>
        <div className="sign-in-folio-foot">
          <div className="sign-in-folio-apps">
            <span className="sign-in-folio-logos" aria-hidden>
              {FEATURED_APPS.map((app) => (
                <span key={app.name} className="sign-in-folio-logo-frame">
                  <Image
                    src={app.logo}
                    alt=""
                    width={18}
                    height={18}
                    className="sign-in-folio-logo"
                  />
                </span>
              ))}
            </span>
            <Text as="span" size="body-sm" tone="muted">
              One account synced across Ma Earth, GainForest, Silvi, and connected apps.
            </Text>
          </div>
          <span className="sign-in-folio-steward">
            <HypercertsMark size={12} />
            <span>Open account infrastructure · Operated by Hypercerts Foundation</span>
          </span>
        </div>
      </div>
    </div>
  );
}
