import { type CertifiedIcon, Feed, LogIn, Overview, Settings } from "@/components/icons";
import { SETTINGS_PATH, under } from "@/lib/routes";

export type SignInDestination = {
  icon: CertifiedIcon;
  title: string;
};

const isFeed = under("/feed");
const isWorkspaceRoot = under("/workspace");
const ACTOR_WORKSPACE_PATH = /^\/[^/]+\/workspace(?:\/|$)/;
const ACTOR_EDIT_PATH = /^\/[^/]+\/edit(?:\/|$)/;

/** Maps a validated `returnTo` path to the icon and heading for the sign-in card. */
export function signInDestination(returnTo: string): SignInDestination {
  const pathname = returnTo.split(/[?#]/, 1)[0] || "/";
  if (SETTINGS_PATH.test(pathname)) {
    return { icon: Settings, title: "Sign in to open Settings" };
  }
  if (isWorkspaceRoot(pathname) || ACTOR_WORKSPACE_PATH.test(pathname)) {
    return { icon: Overview, title: "Sign in to open your Workspace" };
  }
  if (isFeed(pathname)) {
    return { icon: Feed, title: "Sign in to see your Feed" };
  }
  if (ACTOR_EDIT_PATH.test(pathname)) {
    return { icon: Settings, title: "Sign in to edit this profile" };
  }
  if (pathname !== "/") {
    return { icon: LogIn, title: "Sign in to continue" };
  }
  return { icon: LogIn, title: "Sign in to Certified" };
}
