// A profile's Evaluations tab: the evaluations the account authored, newest first.

import { ProfileFeedSkeleton } from "@/components/feed/profile-feed";
import { EvaluationsList } from "@/components/records/evaluations-list";
import { mayEditAccount } from "@/server/groups/memberships";
import { listActorEvaluations } from "@/server/hypercerts/queries";
import { profileActor } from "@/server/routing/profile-route";

export async function ProfileEvaluations({ params }: { params: Promise<{ actor: string }> }) {
  const { actor } = await profileActor(params);
  const [initial, canDelete] = await Promise.all([
    listActorEvaluations(actor.did),
    mayEditAccount(actor.did),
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
