// The app's AT Protocol OAuth client, one per server process, and the code
// exchange that finishes a sign-in.

import "server-only";

import {
  buildAtprotoLoopbackClientMetadata,
  JoseKey,
  NodeOAuthClient,
  type NodeSavedSession,
  type NodeSavedSessionStore,
  OAuthCallbackError,
  type OAuthClientMetadataInput,
  type RuntimeLock,
  requestLocalLock,
} from "@atproto/oauth-client-node";
import type { Did } from "@/lib/records/identifiers";
import { fetchPublicUrl } from "@/server/external/safe-fetch";
import { logError } from "@/server/telemetry/log";
import { CALLBACK_PATH, getOAuthMode, OAUTH_SCOPE } from "./config";
import { requestLock } from "./lock";
import { sessionStore, stateStore } from "./stores";

// Every request the OAuth client makes goes through atproto's safe fetch. A
// visitor chooses which PDS, authorization server and DID document the server
// contacts, so connections to non-public addresses are refused (on every
// redirect hop) and responses are size-capped: the client validates metadata
// and token responses with zod 3, which has no fix for large-array memory
// exhaustion (GHSA-mrhx-c7xc-m3w5, TECH-804).
//
// The same fetch carries the session's calls to the user's PDS, so its
// defaults apply there too: 512 KB responses, 10 second timeout, standard
// ports only. Revisit them when the app uploads or reads blobs.
// allowImplicitRedirect is needed because the client passes Request objects;
// redirects are still checked hop by hop.
const fetch = fetchPublicUrl;

function getWebClientMetadata(publicUrl: string, confidential: boolean): OAuthClientMetadataInput {
  return {
    client_id: `${publicUrl}/.well-known/oauth-client-metadata`,
    client_name: "Certified",
    client_uri: publicUrl,
    logo_uri: `${publicUrl}/brand/brandmark/certified_brandmark_black_512.png`,
    redirect_uris: [`${publicUrl}${CALLBACK_PATH}`],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    scope: OAUTH_SCOPE,
    dpop_bound_access_tokens: true,
    application_type: "web",
    ...(confidential
      ? {
          token_endpoint_auth_method: "private_key_jwt",
          token_endpoint_auth_signing_alg: "ES256",
          jwks_uri: `${publicUrl}/.well-known/jwks.json`,
        }
      : { token_endpoint_auth_method: "none" }),
  };
}

async function createClient(
  // Where the tokens are kept and what guards them: Valkey, unless the client
  // only completes a sign-in (see exchangeCode).
  tokenStore: NodeSavedSessionStore = sessionStore,
  tokenLock: RuntimeLock = requestLock,
): Promise<NodeOAuthClient> {
  const mode = getOAuthMode();
  // A confidential client authenticates to the authorization server with this
  // key, which gets longer-lived sessions. Loopback clients are always public.
  const privateKey = mode.kind === "web" ? process.env.OAUTH_PRIVATE_KEY : undefined;
  const keyset = privateKey ? [await JoseKey.fromImportable(privateKey, "key-1")] : undefined;
  const clientMetadata =
    mode.kind === "web"
      ? getWebClientMetadata(mode.publicUrl, keyset !== undefined)
      : buildAtprotoLoopbackClientMetadata({
          scope: OAUTH_SCOPE,
          redirect_uris: [mode.redirectUri],
        });
  return new NodeOAuthClient({
    clientMetadata,
    keyset,
    stateStore,
    sessionStore: tokenStore,
    requestLock: tokenLock,
    fetch,
  });
}

let client: Promise<NodeOAuthClient> | undefined;
let clientScope: string | undefined;

/** The process-wide OAuth client. A failed setup or scope change rebuilds it. */
export function getOAuthClient(): Promise<NodeOAuthClient> {
  if (!client || clientScope !== OAUTH_SCOPE) {
    clientScope = OAUTH_SCOPE;
    client = createClient();
    client.catch(() => {
      client = undefined;
      clientScope = undefined;
    });
  }
  return client;
}

// upstream: atproto-oauth-adapter
/**
 * Completes the authorization that a callback's `params` carry and hands the
 * new tokens (and app state) to `keep` to store. The process-wide client's
 * callback() can't be used: it revokes the account's previous tokens and stores
 * the new ones in one go, while browser-state CSRF and previous-token validity
 * have to be checked first (finishSignInSession in ./session), and the account
 * is only known once the code is exchanged. So a client of its own exchanges
 * the code and holds the new tokens in memory. As in callback(), tokens that
 * can't be kept are revoked, and the error carries the app state.
 */
export async function exchangeCode(
  params: URLSearchParams,
  keep: (did: Did, tokens: NodeSavedSession, state: string | null) => Promise<void>,
): Promise<void> {
  const issued = new Map<string, NodeSavedSession>();
  // Nothing else reads this store, so a lock in this process will do. The
  // Valkey lock would fail along with Valkey, just when revoking is needed.
  const signInClient = await createClient(
    {
      get: (did) => issued.get(did),
      set: (did, tokens) => {
        issued.set(did, tokens);
      },
      del: (did) => {
        issued.delete(did);
      },
    },
    requestLocalLock,
  );
  const { session, state } = await signInClient.callback(params);
  try {
    const tokens = issued.get(session.did);
    if (!tokens) throw new Error("The code exchange left no tokens");
    await keep(session.did, tokens, state);
  } catch (err) {
    await signInClient
      .revoke(session.did)
      .catch((cause) => logError("[auth] revoke failed", cause, { did: session.did }));
    throw OAuthCallbackError.from(err, params, state ?? undefined);
  }
}
