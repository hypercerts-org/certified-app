import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  PermissionError,
  RecordAlreadyExistsError,
  RecordResolutionError,
  ServiceAuthError,
  SignatureError,
  WriteOutcomeUnknownError,
  WriteRejectedError,
  WriteResultMismatchError,
} from "@hypercerts-org/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
  createSDKContext: vi.fn(),
  getOAuthClient: vi.fn(),
  getCreatedViaSigner: vi.fn(),
  fetchPublicUrl: vi.fn(),
  fetchLatestCommit: vi.fn(),
}));

vi.mock("@/server/telemetry/log", () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));
vi.mock("@hypercerts-org/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk")>()),
  createSDKContext: (...args: unknown[]) => mocks.createSDKContext(...args),
}));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: () => mocks.getOAuthClient(),
}));
vi.mock("@/server/hypercerts/write/created-via", () => ({
  getCreatedViaSigner: () => mocks.getCreatedViaSigner(),
}));
vi.mock("@/server/external/identity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external/identity")>()),
  fetchPublicUrl: (...args: unknown[]) => mocks.fetchPublicUrl(...args),
}));
vi.mock("@/server/hypercerts/write/latest-commit", () => ({
  fetchLatestCommit: (...args: unknown[]) => mocks.fetchLatestCommit(...args),
}));

import { SessionUnavailableError } from "@/server/auth/dal";
import { CGS_DID, CGS_URL, CgsAuthError } from "@/server/groups/cgs";
import {
  getEditFailure,
  getEditOptions,
  getSdkContext,
  getWriteFailure,
  getWriteOptions,
  isConflict,
  isNotFound,
} from "./sdk";

const USER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const ORG = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const SESSION = {
  did: USER,
  fetchHandler: vi.fn(),
} as unknown as OAuthSession;

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getWriteOptions and getEditOptions", () => {
  it("targets the personal repository when actor matches session, and CGS repo otherwise", () => {
    expect(getWriteOptions(SESSION, USER)).toBeUndefined();
    expect(getWriteOptions(SESSION, ORG)).toEqual({ repo: ORG });
  });

  it("requires the latest commit only for an organization edit that also creates a record", async () => {
    mocks.fetchLatestCommit.mockResolvedValue("bafycommit123");

    expect(await getEditOptions(SESSION, USER, { createsRecord: true })).toBeUndefined();
    expect(await getEditOptions(SESSION, ORG, { createsRecord: false })).toEqual({ repo: ORG });
    expect(mocks.fetchLatestCommit).not.toHaveBeenCalled();

    expect(await getEditOptions(SESSION, ORG, { createsRecord: true })).toEqual({
      repo: ORG,
      swapCommit: "bafycommit123",
    });
    expect(mocks.fetchLatestCommit).toHaveBeenCalledWith(ORG);
  });
});

describe("isNotFound", () => {
  it("matches only RecordResolutionError with not_found reason for the given target", () => {
    const target = `at://${ORG}/org.hypercerts.collection/p1`;
    expect(
      isNotFound(new RecordResolutionError("missing", { target, reason: "not_found" }), target),
    ).toBe(true);
    expect(
      isNotFound(new RecordResolutionError("missing", { target, reason: "not_found" }), "other"),
    ).toBe(false);
    expect(
      isNotFound(new RecordResolutionError("down", { target, reason: "unavailable" }), target),
    ).toBe(false);
    expect(isNotFound(new Error("missing"), target)).toBe(false);
  });
});

describe("getWriteFailure, isConflict, and getEditFailure", () => {
  it("preserves unknown outcomes even under RecordAlreadyExistsError and InvalidSwap wrappers and logs them", () => {
    expect(getWriteFailure(new WriteOutcomeUnknownError("op", []), "op")).toBe("unknown");
    expect(getWriteFailure(new WriteResultMismatchError("op", [], []), "op")).toBe("unknown");

    // A CGS read-back finding the fixed key taken after a lost answer carries
    // WriteOutcomeUnknownError as its cause — both as RecordAlreadyExistsError
    // and when singleton upserts re-wrap it as WriteRejectedError (InvalidSwap).
    const unknownExists = new RecordAlreadyExistsError(
      "record already exists after unknown write outcome",
      "at://did:plc:x/app.certified.actor.profile/self",
      [],
      undefined,
      { cause: new WriteOutcomeUnknownError("op", []) },
    );
    expect(isConflict(unknownExists)).toBe(false);
    expect(getWriteFailure(unknownExists, "op")).toBe("unknown");
    expect(getEditFailure(unknownExists, "op")).toBe("unknown");

    const unknownSingletonSwap = new WriteRejectedError(
      "singleton create already exists after unknown write outcome",
      [],
      { status: 400, code: "InvalidSwap" },
      { cause: new WriteOutcomeUnknownError("op", []) },
    );
    expect(isConflict(unknownSingletonSwap)).toBe(false);
    expect(getWriteFailure(unknownSingletonSwap, "op")).toBe("unknown");
    expect(getEditFailure(unknownSingletonSwap, "op")).toBe("unknown");

    expect(mocks.logError).toHaveBeenCalledTimes(6);
  });

  it("classifies SignatureError as unavailable (nothing written) and logs it", () => {
    expect(
      getWriteFailure(
        new SignatureError("bad sig", { key: "did:web:certified.app#signing-key" }),
        "op",
      ),
    ).toBe("unavailable");
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });

  it("maps WriteRejectedError statuses and codes accurately", () => {
    expect(
      getWriteFailure(new WriteRejectedError("op", [], { status: 401, code: undefined }), "op"),
    ).toBe("forbidden");
    expect(
      getWriteFailure(new WriteRejectedError("op", [], { status: 403, code: undefined }), "op"),
    ).toBe("forbidden");
    expect(
      getWriteFailure(
        new RecordAlreadyExistsError(
          "taken",
          "at://did:plc:x/app.certified.actor.profile/self",
          [],
          { status: 400, code: "InvalidSwap" },
        ),
        "op",
      ),
    ).toBe("invalid");
    expect(
      getWriteFailure(new WriteRejectedError("op", [], { status: 408, code: undefined }), "op"),
    ).toBe("unavailable");
    expect(
      getWriteFailure(new WriteRejectedError("op", [], { status: 429, code: undefined }), "op"),
    ).toBe("unavailable");
    expect(
      getWriteFailure(new WriteRejectedError("op", [], { status: 400, code: "InvalidSwap" }), "op"),
    ).toBe("unavailable");
    expect(
      getWriteFailure(
        new WriteRejectedError("op", [], { status: 400, code: "InvalidRecord" }),
        "op",
      ),
    ).toBe("invalid");
  });

  it("distinguishes CAS InvalidSwap conflict from RecordAlreadyExistsError", () => {
    const swap = new WriteRejectedError("changed", [], { status: 400, code: "InvalidSwap" });
    const exists = new RecordAlreadyExistsError(
      "taken",
      "at://did:plc:x/app.certified.actor.profile/self",
      [],
      { status: 400, code: "InvalidSwap" },
    );

    expect(isConflict(swap)).toBe(true);
    expect(getEditFailure(swap, "op")).toBe("conflict");
    expect(isConflict(exists)).toBe(false);
    expect(getEditFailure(exists, "op")).toBe("invalid");
  });

  it("maps PermissionError, ServiceAuthError, and RecordResolutionError by reason and cause", () => {
    expect(getWriteFailure(new PermissionError("not allowed"), "op")).toBe("forbidden");

    const xrpc = (status: number, body: { error: string; message?: string }) =>
      new XrpcResponseError(
        { method: "com.atproto.server.getServiceAuth" } as never,
        new Response(null, { status }),
        { encoding: "application/json", body },
      );

    expect(
      getWriteFailure(
        new ServiceAuthError("denied", "app.certified.group.repo.putRecord", {
          cause: xrpc(403, { error: "Forbidden" }),
        }),
        "op",
      ),
    ).toBe("forbidden");
    expect(
      getWriteFailure(
        new ServiceAuthError("scope", "app.certified.group.repo.putRecord", {
          cause: xrpc(400, { error: "InvalidRequest", message: "missing scope" }),
        }),
        "op",
      ),
    ).toBe("forbidden");
    expect(
      getWriteFailure(new ServiceAuthError("down", "app.certified.group.repo.putRecord"), "op"),
    ).toBe("unavailable");

    expect(
      getWriteFailure(
        new RecordResolutionError("missing", {
          target: "at://did:plc:x/col/1",
          reason: "not_found",
        }),
        "op",
      ),
    ).toBe("invalid");
    expect(
      getWriteFailure(
        new RecordResolutionError("malformed", {
          target: "at://did:plc:x/col/1",
          reason: "invalid",
        }),
        "op",
      ),
    ).toBe("invalid");
    expect(
      getWriteFailure(
        new RecordResolutionError("timeout", {
          target: "at://did:plc:x/col/1",
          reason: "unavailable",
        }),
        "op",
      ),
    ).toBe("unavailable");
  });

  it("maps TypeError to invalid, SessionUnavailableError to unavailable without logging, and logs unexpected errors", () => {
    expect(getWriteFailure(new TypeError("bad input"), "op")).toBe("invalid");
    expect(mocks.logError).not.toHaveBeenCalled();

    expect(getWriteFailure(new SessionUnavailableError(), "op")).toBe("unavailable");
    expect(mocks.logError).not.toHaveBeenCalled();

    expect(getWriteFailure(new Error("unexpected"), "op")).toBe("unavailable");
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });
});

describe("getSdkContext fetch routing and CGS JWT guard", () => {
  let fetchImpl: typeof fetch | undefined;

  beforeEach(() => {
    fetchImpl = undefined;
    mocks.createSDKContext.mockImplementation((options: unknown) => {
      fetchImpl = (options as { fetch: typeof fetch }).fetch;
      return {};
    });
    mocks.getOAuthClient.mockResolvedValue({ identityResolver: {} });
    mocks.getCreatedViaSigner.mockResolvedValue({ status: "disabled", reason: "test" });
    mocks.fetchPublicUrl.mockResolvedValue(new Response(null));
  });

  it("passes the #created-via signer only when ready", async () => {
    const fakeSigner = { sign: vi.fn() };
    mocks.getCreatedViaSigner.mockResolvedValueOnce({
      status: "ready",
      did: "did:web:certified.app",
      keyId: "did:web:certified.app#created-via",
      publicKeyMultibase: "zKey",
      signer: fakeSigner,
    });

    await getSdkContext(SESSION);
    expect(mocks.createSDKContext).toHaveBeenLastCalledWith(
      expect.objectContaining({ signer: fakeSigner }),
    );

    await getSdkContext(SESSION);
    const secondCall = mocks.createSDKContext.mock.calls[1]?.[0] as Record<string, unknown>;
    expect("signer" in secondCall).toBe(false);
  });

  it("routes the configured CGS origin through bounded direct fetch and every other host through fetchPublicUrl", async () => {
    const directFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null),
    );
    vi.stubGlobal("fetch", directFetch);

    await getSdkContext(SESSION);
    const runFetch = fetchImpl;
    if (!runFetch) throw new Error("getSdkContext did not pass a fetch function");

    const controller = new AbortController();
    const cgsUrl = new URL("/xrpc/app.certified.group.member.list", CGS_URL);
    const validToken = makeJwt({
      iss: SESSION.did,
      aud: `${CGS_DID}#certified_group_service`,
      lxm: "app.certified.group.member.list",
    });

    await runFetch(cgsUrl.href, {
      headers: { authorization: `Bearer ${validToken}` },
      signal: controller.signal,
    });

    expect(directFetch).toHaveBeenCalledTimes(1);
    const init = directFetch.mock.calls[0]?.[1];
    expect(init?.redirect).toBe("error");
    expect(init?.headers).toEqual({ authorization: `Bearer ${validToken}` });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    controller.abort();
    expect(init?.signal?.aborted).toBe(true);
    expect(mocks.fetchPublicUrl).not.toHaveBeenCalled();

    await runFetch("https://pds.example/xrpc/com.atproto.repo.getRecord", { headers: {} });
    await runFetch("https://other.example/xrpc/app.certified.group.member.list");
    expect(mocks.fetchPublicUrl).toHaveBeenCalledTimes(2);
    expect(directFetch).toHaveBeenCalledTimes(1);
  });

  it("blocks outbound CGS requests with mismatched service-auth JWT iss before hitting the network and maps CgsAuthError to forbidden", async () => {
    const directFetch = vi.fn(async () => new Response(null));
    vi.stubGlobal("fetch", directFetch);

    await getSdkContext(SESSION);
    const runFetch = fetchImpl;
    if (!runFetch) throw new Error("getSdkContext did not pass a fetch function");

    const cgsUrl = new URL("/xrpc/app.certified.group.member.list", CGS_URL);
    const stolenToken = makeJwt({
      iss: "did:plc:victim111111111111111111",
      aud: `${CGS_DID}#certified_group_service`,
      lxm: "app.certified.group.member.list",
    });

    await expect(
      runFetch(cgsUrl.href, { headers: { authorization: `Bearer ${stolenToken}` } }),
    ).rejects.toBeInstanceOf(CgsAuthError);
    await expect(
      runFetch(new Request(cgsUrl.href, { headers: { authorization: `Bearer ${stolenToken}` } })),
    ).rejects.toBeInstanceOf(CgsAuthError);
    expect(directFetch).not.toHaveBeenCalled();

    expect(
      getWriteFailure(
        new Error("wrapped", { cause: new CgsAuthError(new Error("bad iss")) }),
        "op",
      ),
    ).toBe("forbidden");
    expect(
      getWriteFailure(
        new WriteOutcomeUnknownError("op", [], {
          cause: new Error("fetch failed", { cause: new CgsAuthError(new Error("bad iss")) }),
        }),
        "op",
      ),
    ).toBe("forbidden");
  });
});
