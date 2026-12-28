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

  /** Stands in for NodeOAuthClient: moves tokens only through its configured store. */
  class FakeClient {
    options: { sessionStore: TokenStore; requestLock: unknown };

    constructor(options: { sessionStore: TokenStore; requestLock: unknown }) {
      this.options = options;
      clients.push(this);
    }

    async callback() {
      this.options.sessionStore.set(DID, ISSUED);
      return { session: { did: DID }, state: "the-app-state" };
    }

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

import { exchangeCode, getOAuthClient } from "./oauth-client";

const callbackParams = () => new URLSearchParams({ code: "made-up-code", state: "made-up-state" });

describe("oauth-client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.clients.length = 0;
    vi.stubGlobal("fetch", mocks.network);
  });

  afterEach(() => {
    expect(mocks.network).not.toHaveBeenCalled();
  });

  it("isolates exchanged tokens from Valkey and hands them to keep", async () => {
    const keep = vi.fn(async () => {});

    const signIn = await exchangeCode(callbackParams(), keep);

    expect(signIn).toEqual({ did: mocks.DID, state: "the-app-state" });
    expect(keep).toHaveBeenCalledWith(mocks.DID, mocks.ISSUED);

    const [signInClient] = mocks.clients;
    expect(signInClient?.options.sessionStore).not.toBe(mocks.valkeyTokens);
    for (const command of Object.values(mocks.valkeyTokens)) {
      expect(command).not.toHaveBeenCalled();
    }
    expect(mocks.revokedAtServer).not.toHaveBeenCalled();
  });

  it("revokes newly issued tokens when keep fails, preserving state and cause in OAuthCallbackError", async () => {
    const failure = new Error("Valkey request failed");
    const keep = vi.fn(async () => {
      throw failure;
    });

    const thrown = await exchangeCode(callbackParams(), keep).catch((err: unknown) => err);

    expect(mocks.revokedAtServer).toHaveBeenCalledWith(mocks.ISSUED);
    expect(thrown).toBeInstanceOf(mocks.FakeCallbackError);
    const error = thrown as InstanceType<typeof mocks.FakeCallbackError>;
    expect(error.state).toBe("the-app-state");
    expect(error.cause).toBe(failure);
  });

  it("uses requestLocalLock during callback so rollback revocation works even when Valkey is down", async () => {
    await exchangeCode(callbackParams(), async () => {});

    const [signInClient] = mocks.clients;
    expect(signInClient?.options.requestLock).toBe(mocks.localLock);
  });

  it("keeps the process-wide client on Valkey sessionStore and Valkey requestLock", async () => {
    await getOAuthClient();

    const [client] = mocks.clients;
    expect(client?.options.sessionStore).toBe(mocks.valkeyTokens);
    expect(client?.options.requestLock).toBe(mocks.valkeyLock);
  });
});
