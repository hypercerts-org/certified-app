// Prints the accounts on Certified's development and test servers that have
// records in the Hypercerts index but aren't in index.ts yet, as lines for
// its second group. Run it now and then, check the output, and paste it in:
//
//   node src/server/hypercerts/test-accounts/find-test-server-accounts.mjs
//
// Production accounts that exist for testing (the third group) are found by
// hand: search Explore for "test", "QA", "E2E" and "staging".

import { readFile } from "node:fs/promises";

const SERVERS = [
  "https://dev.certified.app",
  "https://pds1.test.certified.app",
  "https://epds1.test.certified.app",
  "https://pds-eu-west4.test.certified.app",
];
const API = "https://api.hypercerts.dev/xrpc";
/** Requests at a time. */
const CONCURRENCY = 8;

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

/** The active accounts on a server, from its list of repositories. */
async function accountsOn(server) {
  const dids = [];
  let cursor;
  do {
    const params = new URLSearchParams({ limit: "1000", ...(cursor ? { cursor } : {}) });
    const page = await get(`${server}/xrpc/com.atproto.sync.listRepos?${params}`);
    for (const repo of page.repos) if (repo.active !== false) dids.push(repo.did);
    cursor = page.cursor;
  } while (cursor);
  return dids;
}

const call = (nsid, params) => get(`${API}/${nsid}?${new URLSearchParams(params)}`);

/** Whether the index has a profile, organization or any record the account published. */
async function inIndex(did) {
  const { actor } = await call("app.certified.actor.getActor", { actor: did });
  if (actor.profile || actor.organization) return true;
  const lists = [
    ["org.hypercerts.collection.listCollections", "collections"],
    ["org.hypercerts.claim.listActivities", "activities"],
    ["app.certified.badge.listBadgeDefinitions", "badgeDefinitions"],
    ["app.certified.badge.listBadgeAwards", "badgeAwards"],
    ["org.hypercerts.funding.listReceipts", "receipts"],
  ];
  for (const [nsid, key] of lists) {
    if ((await call(nsid, { authors: did, limit: "1" }))[key].length > 0) return true;
  }
  return false;
}

/** Runs `job` on each item, CONCURRENCY at a time, in order. */
async function each(items, job) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await job(items[i]);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

const listed = await readFile(new URL("./index.ts", import.meta.url), "utf8");
for (const server of SERVERS) {
  const dids = (await accountsOn(server)).filter((did) => !listed.includes(`"${did}"`));
  const missing = await each(dids, async (did) => {
    if (!(await inIndex(did))) return null;
    const { handle } = await get(`${server}/xrpc/com.atproto.repo.describeRepo?repo=${did}`);
    return `  "${did}", // ${handle}`;
  });
  const lines = missing
    .filter(Boolean)
    .sort((a, b) => a.split("// ")[1].localeCompare(b.split("// ")[1]));
  console.log(`// ${server}: ${lines.length} new`);
  for (const line of lines) console.log(line);
}
