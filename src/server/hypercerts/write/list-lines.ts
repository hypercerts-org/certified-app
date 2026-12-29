// What the lines pasted into a list name: usernames, DIDs, Certified links and
// AT-URIs, sorted into what the list can hold and what it can't.
import "server-only";

import type { l } from "@atproto/lex";
import type { AtUri } from "@/lib/records/identifiers";
import { isAllowedInList } from "@/lib/records/lists";
import { getIndexedEndorsementsOf } from "@/server/hypercerts/queries";
import { readPublicRecord, resolveAccountProfileRef } from "@/server/hypercerts/write/repo-reads";
import { resolveAwardSubject } from "@/server/hypercerts/write/resolve-target";

/** The record `line` names, or the account when the list holds endorsements; null when not found. */
async function resolveLine(
  line: string,
  listType: string,
): Promise<{ did: l.DidString } | { uri: AtUri; value: unknown } | null> {
  const subject = await resolveAwardSubject(line);
  if (!subject) return null;
  if ("uri" in subject) return readPublicRecord(subject.uri);
  const did = subject.did;
  if (listType === "list:endorsements") return { did };
  const profile = await resolveAccountProfileRef(did);
  return profile && { uri: profile.uri, value: null };
}

/**
 * Finds what `lines` name for a list of type `listType` in `repo`: the records
 * to list (`uris`), the lines naming nothing (`unresolved`) and those naming
 * something the list doesn't hold (`wrongKind`). An account pasted into an
 * endorsements list stands for `repo`'s endorsement of it, or is one
 * `toEndorse`. Writes nothing.
 */
export async function resolveListLines(repo: l.DidString, listType: string, lines: string[]) {
  const uris: AtUri[] = [];
  const unresolved: string[] = [];
  const wrongKind: string[] = [];
  const accounts = new Set<l.DidString>();

  const found = await Promise.all(lines.map((line) => resolveLine(line, listType)));
  for (const [i, line] of lines.entries()) {
    const item = found[i];
    if (!item) unresolved.push(line);
    else if ("did" in item && item.did !== repo) accounts.add(item.did);
    else if ("uri" in item && isAllowedInList(listType, item.uri, item.value)) uris.push(item.uri);
    else wrongKind.push(line);
  }

  const toEndorse: l.DidString[] = [];
  if (accounts.size > 0) {
    const endorsements = await getIndexedEndorsementsOf(repo, [...accounts]);
    for (const did of accounts) {
      const endorsement = endorsements.get(did);
      if (endorsement) uris.push(endorsement.uri);
      else toEndorse.push(did);
    }
  }
  return { uris, toEndorse, unresolved, wrongKind };
}
