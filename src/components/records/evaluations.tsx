// A profile's Evaluations tab: the evaluations the account authored, newest first.

import { ProfileFeedSkeleton } from "@/components/feed/profile-feed";
import { EvaluationsList } from "@/components/records/evaluations-list";
import { canEditAccount } from "@/server/groups/memberships";
import { getActorEvaluations } from "@/server/hypercerts/queries";
import type { Profile } from "@/server/routing/profile-route";

export async function ProfileEvaluations({ loading }: { loading: Promise<Profile> }) {
  const { actor } = await loading;
  const [initial, canDelete] = await Promise.all([
    getActorEvaluations(actor.did),
    canEditAccount(actor.did),
  ]);
  return (
    <div className="profile-list-page">
      <EvaluationsList actorDid={actor.did} initial={initial} canDelete={canDelete} />
    </div>
  );
}

export function ProfileEvaluationsSkeleton() {
  return (
    <div className="profile-list-page">
      <ProfileFeedSkeleton />
    </div>
  );
}
