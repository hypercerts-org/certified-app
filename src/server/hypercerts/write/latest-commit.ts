// The target repository's latest commit, read from its PDS before an SDK edit
// so CGS multi-record organization writes can pass it as `swapCommit`.
import "server-only";

import { l, xrpc } from "@atproto/lex";
import { fetchPublicUrl, getPdsUrl } from "@/server/external/identity";

// Not among the lexicons bundled with Client; the SDK defines it the same way.
const getLatestCommit = l.query(
  "com.atproto.sync.getLatestCommit",
  l.params({ did: l.string({ format: "did" }) }),
  l.jsonPayload({ cid: l.string({ format: "cid" }), rev: l.string() }),
  ["RepoNotFound", "RepoTakendown", "RepoSuspended", "RepoDeactivated"],
);

/** The CID of `did`'s latest repository commit, asked of the PDS that hosts it. */
export async function fetchLatestCommit(did: l.DidString): Promise<l.CidString> {
  const service = await getPdsUrl(did);
  const { body } = await xrpc({ service, fetch: fetchPublicUrl }, getLatestCommit, {
    params: { did },
  });
  return body.cid;
}
