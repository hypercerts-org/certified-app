// The sign-in card's title and icon for where you are headed, and its error
// messages.

import {
  Feed,
  type HypercertsIcon,
  LogIn,
  Overview,
  Settings,
} from "@hypercerts-org/ui-react/icons";
import { createPathMatcher, SETTINGS_PATH, WORKSPACE_PATH } from "@/lib/navigation/routes";
import { decodePathname } from "@/lib/records/validate";
import type { SignInError } from "@/server/auth/start-sign-in";

export type SignInDestination = {
  icon: HypercertsIcon;
  title: string;
};

const isFeed = createPathMatcher("/feed");

/** Maps a validated `returnTo` path to the icon and heading for the sign-in card. */
export function getSignInDestination(returnTo: string): SignInDestination {
  const pathname = decodePathname(returnTo.split(/[?#]/, 1)[0] || "/");
  if (SETTINGS_PATH.test(pathname)) {
    return { icon: Settings, title: "Sign in to open Settings" };
  }
  if (WORKSPACE_PATH.test(pathname)) {
    if (/\/edit(?:\/|$)/.test(pathname)) {
      return { icon: Settings, title: "Sign in to edit this profile" };
    }
    return { icon: Overview, title: "Sign in to open your Workspace" };
  }
  if (isFeed(pathname)) {
    return { icon: Feed, title: "Sign in to see your Feed" };
  }
  if (pathname !== "/") {
    return { icon: LogIn, title: "Sign in to continue" };
  }
  return { icon: LogIn, title: "Sign in to Certified" };
}

// Why a sign-in failed, as plainly as the 404 page. Failures on our side are
// logged where they happen ("[auth] …"), so there is nothing to report here.
const FALLBACK_REASON = "Sign-in didn't complete. Please try again.";

const SIGN_IN_ERROR_REASONS = new Map<string, string>([
  ["denied", "Sign-in was cancelled."],
  ["failed", FALLBACK_REASON],
  ["unavailable", "Sign-in is unavailable right now. Please try again in a moment."],
  ["busy", "Too many sign-in attempts. Please wait a minute and try again."],
  ["handle", "There's no account with that username. Check the spelling and try again."],
] satisfies [SignInError, string][]);

/** Maps an untrusted `?reason=` query value to its plain-language message. */
export function parseSignInErrorReason(reason: string | undefined): string {
  return (reason && SIGN_IN_ERROR_REASONS.get(reason)) || FALLBACK_REASON;
}
