// A record's author on its page, with the handle its account's API view
// gives (withAuthorHandle in server/routing/record-params). When it has none, the page
// doesn't wait for one, which takes outside lookups: the link leads to the
// author's DID at once (which redirects to the handle), and to the handle
// once it is checked.

import { IdentityLink } from "@hypercerts-org/ui-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { toIdentityProps } from "@/components/accounts/actor";
import { getActorHref } from "@/lib/navigation/routes";
import { getHandle } from "@/server/external/identity";
import type { ActorCard } from "@/server/hypercerts/views";

/** The author's link: by DID at once, then by its handle once that is checked. */
export function AuthorLink({ author }: { author: ActorCard }) {
  return (
    <Suspense fallback={<IdentityLink {...toIdentityProps(author)} href={getActorHref(author)} />}>
      <AuthorLinkWithHandle author={author} />
    </Suspense>
  );
}

async function AuthorLinkWithHandle({ author }: { author: ActorCard }) {
  await connection(); // per visit: not in the cached page
  const handle = author.handle ?? (await getHandle(author.did));
  const card = { ...author, handle };
  return <IdentityLink {...toIdentityProps(card)} href={getActorHref(card)} />;
}
