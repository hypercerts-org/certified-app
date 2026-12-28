import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const DID = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
  const ISSUED = { tokenSet: { sub: DID, access_token: "new-access-token" } };

  type TokenStore = {
    get(did: string): unknown;
    set(did: string, tokens: unknown): void;
    del(did: string): void;
  };

  const clients: FakeClient[] = [];
  const revokedAtServer = vi.fn();

  /** Stands in for NodeOAuthClient: it only moves tokens through its store. */
  class FakeClient {
    options: { sessionStore: TokenStore; requestLock: unknown };

    constructor(options: { sessionStore: TokenStore; requestLock: unknown }) {
      this.options = options;
      clients.push(this);
    }

    /** As the real callback(): stores the tokens the exchange returned. */
    async callback() {
      this.options.sessionStore.set(DID, ISSUED);
      return { session: { did: DID }, state: "the-app-state" };
    }

    /** As the real revoke(): revokes what its store holds, then deletes it. */
    async revoke(did: string) {
      const tokens = this.options.sessionStore.get(did);
      if (tokens) revokedAtServer(tokens);
      this.options.sessionStore.del(did);
    }
  }

  class FakeCallbackError extends Error {
    params: URLSearchParams;
    state?: string;

    constructor(params: URLSearchParams, state?: string, cause?: unknown) {
      super("OAuth callback error", { cause });
      this.params = params;
      this.state = state;
    }

    static from(err: unknown, params: URLSearchParams, state?: string) {
      return err instanceof FakeCallbackError ? err : new FakeCallbackError(params, state, err);
    }
  }

  return {
    DID,
    ISSUED,
    clients,
    revokedAtServer,
    FakeClient,
    FakeCallbackError,
    valkeyTokens: { get: vi.fn(), set: vi.fn(), del: vi.fn() },
    valkeyLock: vi.fn(),
    localLock: vi.fn(),
    network: vi.fn(() => {
      throw new Error("These tests must not reach the network");
    }),
    logError: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@atproto/oauth-client-node", () => ({
  buildAtprotoLoopbackClientMetadata: () => ({}),
  JoseKey: { fromImportable: async () => ({}) },
  NodeOAuthClient: mocks.FakeClient,
  OAuthCallbackError: mocks.FakeCallbackError,
  requestLocalLock: mocks.localLock,
}));
vi.mock("@/server/telemetry/log", () => ({ logError: mocks.logError }));
vi.mock("@/server/external/safe-fetch", () => ({ safeFetch: mocks.network }));
vi.mock("./config", () => ({
  CALLBACK_PATH: "/oauth/callback",
  OAUTH_SCOPE: "atproto",
  oauthMode: () => ({ kind: "loopback", redirectUri: "http://127.0.0.1:3000/oauth/callback" }),
}));
vi.mock("./lock", () => ({ requestLock: mocks.valkeyLock }));
vi.mock("./stores", () => ({ sessionStore: mocks.valkeyTokens, stateStore: {} }));

const { exchangeCode, getOAuthClient } = await import("./oauth-client");

const callbackParams = () => new URLSearchParams({ code: "made-up-code", state: "made-up-state" });

describe("exchangeCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.clients.length = 0;
    vi.stubGlobal("fetch", mocks.network);
  });
  afterEach(() => {
    expect(mocks.network).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("leaves the account's stored tokens alone and hands the new ones to `keep`", async () => {
    // The process-wide client's callback() would have revoked and replaced the
    // stored tokens by now, before anyone could check what they were worth.
    const keep = vi.fn(async () => {});

    const signIn = await exchangeCode(callbackParams(), keep);

    expect(signIn).toEqual({ did: mocks.DID, state: "the-app-state" });
    expect(keep).toHaveBeenCalledWith(mocks.DID, mocks.ISSUED, "the-app-state");
    const [signInClient] = mocks.clients;
    expect(signInClient.options.sessionStore).not.toBe(mocks.valkeyTokens);
    for (const command of Object.values(mocks.valkeyTokens)) expect(command).not.toHaveBeenCalled();
    expect(mocks.revokedAtServer).not.toHaveBeenCalled();
  });

  it("revokes the new tokens when they can't be kept, and fails with the app state", async () => {
    // Nobody holds tokens that were not stored: without the revocation they
    // would stay valid at the authorization server.
    const failure = new Error("Valkey request failed");
    const keep = vi.fn(async () => {
      throw failure;
    });

    const thrown = await exchangeCode(callbackParams(), keep).catch((err: unknown) => err);

    expect(mocks.revokedAtServer).toHaveBeenCalledWith(mocks.ISSUED);
    expect(thrown).toBeInstanceOf(mocks.FakeCallbackError);
    const error = thrown as InstanceType<typeof mocks.FakeCallbackError>;
    // The callback route reads the page to return to from the state.
    expect(error.state).toBe("the-app-state");
    expect(error.cause).toBe(failure);
  });

  it("revokes without Valkey's lock, which fails when Valkey does", async () => {
    await exchangeCode(callbackParams(), async () => {});

    const [signInClient] = mocks.clients;
    expect(signInClient.options.requestLock).toBe(mocks.localLock);
  });

  it("keeps the process-wide client on the tokens and the lock in Valkey", async () => {
    await getOAuthClient();

    const [client] = mocks.clients;
    expect(client.options.sessionStore).toBe(mocks.valkeyTokens);
    expect(client.options.requestLock).toBe(mocks.valkeyLock);
  });
});
