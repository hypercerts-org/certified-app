// A profile's Evaluations tab: the evaluations the account authored, newest first.

import { EvaluationsList } from "@/components/evaluations-list";
import { ProfileFeedSkeleton } from "@/components/profile-feed";
import { listActorEvaluations } from "@/lib/hypercerts/queries";
import { mayEditAccount } from "@/lib/memberships";
import { profileActor } from "@/lib/profile-route";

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
