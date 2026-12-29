// /feed: what the accounts you follow and trust have been doing.

import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { type FeedViewer, NetworkFeed } from "@/components/feed/network-feed";
import {
  DEFAULT_FEED_KINDS,
  DEFAULT_ORGANIZATION_QUALITY,
  type NetworkFeedEntry,
} from "@/lib/records/feed-grouping";
import { getSignInHref } from "@/lib/records/validate";
import { getActingAs } from "@/server/auth/acting-as";
import { getUser } from "@/server/auth/dal";
import {
  getNetworkFeed,
  getTrustedEvaluatorDids,
  getTrustedEvaluators,
} from "@/server/external/views-service";
import type { Page } from "@/server/hypercerts/views";
import { logError } from "@/server/telemetry/log";

// The network feed. The page renders its frame at once and hands the client
// three promises it waits on where they are shown: the viewer (the header's
// line), the trusted endorsers (the filters' list) and the first page (the
// feed), each behind its own skeleton. Nothing here is awaited at the top.

export const ensureStatic = "prefetch";

export const metadata: Metadata = {
  title: "Feed",
  robots: { index: false },
};

/** The signed-in account, or the group it acts as; null when signed out or unreadable. */
async function loadViewer(): Promise<FeedViewer | null> {
  // At request time only: the page itself is prerendered, this is per viewer.
  await connection();
  try {
    const user = await getUser();
    if (!user) return null;
    const viewerDid = (await getActingAs()) ?? user.did;
    return { viewerDid, asGroup: viewerDid !== user.did };
  } catch (err) {
    unstable_rethrow(err);
    logError("[feed] viewer failed", err);
    return null;
  }
}

/** The first page for the default filters; null when the service fails (the client retries). */
async function loadFirstPage(
  viewer: Promise<FeedViewer | null>,
): Promise<Page<NetworkFeedEntry> | null> {
  const [v, trustedEvaluators] = await Promise.all([viewer, getTrustedEvaluatorDids()]);
  if (!v) return null;
  try {
    return await getNetworkFeed({
      viewerDid: v.viewerDid,
      trustedEvaluators,
      organizationQuality: DEFAULT_ORGANIZATION_QUALITY,
      kinds: DEFAULT_FEED_KINDS,
    });
  } catch (err) {
    unstable_rethrow(err);
    logError("[feed] initial feed load failed", err, { viewerDid: v.viewerDid });
    return null;
  }
}

/** Sends a signed-out visitor to sign in; renders nothing. */
async function SignedInOnly() {
  if (!(await getUser())) redirect(getSignInHref("/feed"));
  return null;
}

export default function FeedPage() {
  const viewer = loadViewer();
  const evaluators = getTrustedEvaluators();
  return (
    <>
      <Suspense fallback={null}>
        <SignedInOnly />
      </Suspense>
      <NetworkFeed viewer={viewer} evaluators={evaluators} firstPage={loadFirstPage(viewer)} />
    </>
  );
}
