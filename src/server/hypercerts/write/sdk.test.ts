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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionUnavailableError } from "@/server/auth/dal";
import { CGS_DID, CGS_URL, CgsAuthError } from "@/server/groups/cgs";
import { editFailureReason, isConflict, sdkContext, writeFailure } from "./sdk";

vi.mock("server-only", () => ({}));
const logError = vi.fn();
vi.mock("@/server/telemetry/log", () => ({ logError: (...args: unknown[]) => logError(...args) }));

const sdkContextMocks = vi.hoisted(() => ({
  createSDKContext: vi.fn(),
  getOAuthClient: vi.fn(),
  getCreatedViaSigner: vi.fn(),
  safeFetch: vi.fn(),
}));
vi.mock("@hypercerts-org/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypercerts-org/sdk")>()),
  createSDKContext: (...args: unknown[]) => sdkContextMocks.createSDKContext(...args),
}));
vi.mock("@/server/auth/oauth-client", () => ({
  getOAuthClient: () => sdkContextMocks.getOAuthClient(),
}));
vi.mock("@/server/hypercerts/write/created-via", () => ({
  getCreatedViaSigner: () => sdkContextMocks.getCreatedViaSigner(),
}));
vi.mock("@/server/external/identity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/external/identity")>()),
  safeFetch: (...args: unknown[]) => sdkContextMocks.safeFetch(...args),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  logError.mockClear();
});

describe("writeFailure", () => {
  it("classifies unknown, result-mismatch, and unknown-cause rejected errors as unknown and logs them", () => {
    expect(writeFailure(new WriteOutcomeUnknownError("op", []), "op")).toBe("unknown");
    expect(writeFailure(new WriteResultMismatchError("op", [], []), "op")).toBe("unknown");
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
    expect(writeFailure(unknownExists, "op")).toBe("unknown");
    expect(editFailureReason(unknownExists, "op")).toBe("unknown");

    const unknownSingletonSwap = new WriteRejectedError(
      "singleton create already exists after unknown write outcome",
      [],
      { status: 400, code: "InvalidSwap" },
      { cause: new WriteOutcomeUnknownError("op", []) },
    );
    expect(isConflict(unknownSingletonSwap)).toBe(false);
    expect(writeFailure(unknownSingletonSwap, "op")).toBe("unknown");
    expect(editFailureReason(unknownSingletonSwap, "op")).toBe("unknown");

    expect(logError).toHaveBeenCalledTimes(6);
  });

  it("classifies SignatureError as unavailable (nothing written) and logs it", () => {
    expect(
      writeFailure(
        new SignatureError("bad sig", { key: "did:web:certified.app#signing-key" }),
        "op",
      ),
    ).toBe("unavailable");
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("maps WriteRejectedError statuses accurately (401/403 forbidden, RecordAlreadyExistsError invalid, 408/429/InvalidSwap unavailable, 4xx invalid)", () => {
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 401, code: undefined }), "op"),
    ).toBe("forbidden");
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 403, code: undefined }), "op"),
    ).toBe("forbidden");
    expect(
      writeFailure(
        new RecordAlreadyExistsError(
          "taken",
          "at://did:plc:x/app.certified.actor.profile/self",
          [],
          {
            status: 400,
            code: "InvalidSwap",
          },
        ),
        "op",
      ),
    ).toBe("invalid");
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 408, code: undefined }), "op"),
    ).toBe("unavailable");
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 429, code: undefined }), "op"),
    ).toBe("unavailable");
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 400, code: "InvalidSwap" }), "op"),
    ).toBe("unavailable");
    expect(
      writeFailure(new WriteRejectedError("op", [], { status: 400, code: "InvalidRecord" }), "op"),
    ).toBe("invalid");
  });

  it("maps PermissionError, ServiceAuthError, and RecordResolutionError by reason/cause", () => {
    expect(writeFailure(new PermissionError("not allowed"), "op")).toBe("forbidden");

    const authDenied = new XrpcResponseError(
      { method: "com.atproto.server.getServiceAuth" } as never,
      { status: 403, headers: new Headers(), body: { error: "Forbidden" } } as never,
    );
    expect(
      writeFailure(
        new ServiceAuthError("denied", "app.certified.group.repo.putRecord", {
          cause: authDenied,
        }),
        "op",
      ),
    ).toBe("forbidden");
    expect(
      writeFailure(new ServiceAuthError("down", "app.certified.group.repo.putRecord"), "op"),
    ).toBe("unavailable");

    expect(
      writeFailure(
        new RecordResolutionError("missing", {
          target: "at://did:plc:x/col/1",
          reason: "not_found",
        }),
        "op",
      ),
    ).toBe("invalid");
    expect(
      writeFailure(
        new RecordResolutionError("malformed", {
          target: "at://did:plc:x/col/1",
          reason: "invalid",
        }),
        "op",
      ),
    ).toBe("invalid");
    expect(
      writeFailure(
        new RecordResolutionError("timeout", {
          target: "at://did:plc:x/col/1",
          reason: "unavailable",
        }),
        "op",
      ),
    ).toBe("unavailable");
  });

  it("maps TypeError to invalid, SessionUnavailableError to unavailable without logging, and logs unexpected errors", () => {
    expect(writeFailure(new TypeError("bad input"), "op")).toBe("invalid");
    expect(logError).not.toHaveBeenCalled();

    expect(writeFailure(new SessionUnavailableError(), "op")).toBe("unavailable");
    expect(logError).not.toHaveBeenCalled();

    expect(writeFailure(new Error("unexpected"), "op")).toBe("unavailable");
    expect(logError).toHaveBeenCalledTimes(1);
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
    expect(editFailureReason(swap, "op")).toBe("conflict");
    expect(isConflict(exists)).toBe(false);
    expect(editFailureReason(exists, "op")).toBe("invalid");
  });
});

describe("sdkContext fetch routing", () => {
  const SESSION = {
    did: "did:plc:ewvi7nxzyoun6zhxrhs64oiz",
    fetchHandler: vi.fn(),
  } as unknown as OAuthSession;
  let fetchImpl: typeof fetch | undefined;

  beforeEach(() => {
    fetchImpl = undefined;
    sdkContextMocks.createSDKContext.mockReset().mockImplementation((options: unknown) => {
      fetchImpl = (options as { fetch: typeof fetch }).fetch;
      return {};
    });
    sdkContextMocks.getOAuthClient.mockReset().mockResolvedValue({ identityResolver: {} });
    sdkContextMocks.getCreatedViaSigner
      .mockReset()
      .mockResolvedValue({ status: "disabled", reason: "test" });
    sdkContextMocks.safeFetch.mockReset().mockResolvedValue(new Response(null));
  });

  const makeJwt = (payload: Record<string, unknown>) =>
    `${Buffer.from(JSON.stringify({ typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

  it("routes the configured CGS origin through bounded direct fetch and every other host through safeFetch", async () => {
    const directFetch = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null),
    );
    vi.stubGlobal("fetch", directFetch);
    await sdkContext(SESSION);
    const runFetch = fetchImpl;
    if (!runFetch) throw new Error("sdkContext did not pass a fetch function");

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
    expect(sdkContextMocks.safeFetch).not.toHaveBeenCalled();

    await runFetch("https://pds.example/xrpc/com.atproto.repo.getRecord", { headers: {} });
    expect(sdkContextMocks.safeFetch).toHaveBeenCalledTimes(1);
    expect(directFetch).toHaveBeenCalledTimes(1);

    await runFetch("https://other.example/xrpc/app.certified.group.member.list");
    expect(sdkContextMocks.safeFetch).toHaveBeenCalledTimes(2);
    expect(directFetch).toHaveBeenCalledTimes(1);
  });

  it("blocks outbound CGS requests carrying another account's service-auth JWT before hitting the network", async () => {
    const directFetch = vi.fn(async () => new Response(null));
    vi.stubGlobal("fetch", directFetch);
    await sdkContext(SESSION);
    const runFetch = fetchImpl;
    if (!runFetch) throw new Error("sdkContext did not pass a fetch function");

    const cgsUrl = new URL("/xrpc/app.certified.group.member.list", CGS_URL);
    const stolenToken = makeJwt({
      iss: "did:plc:victim111111111111111111",
      aud: `${CGS_DID}#certified_group_service`,
      lxm: "app.certified.group.member.list",
    });
    await expect(
      runFetch(cgsUrl.href, { headers: { authorization: `Bearer ${stolenToken}` } }),
    ).rejects.toBeInstanceOf(CgsAuthError);
    expect(directFetch).not.toHaveBeenCalled();
    expect(
      writeFailure(new Error("wrapped", { cause: new CgsAuthError(new Error("bad iss")) }), "op"),
    ).toBe("forbidden");
    expect(
      writeFailure(
        new WriteOutcomeUnknownError("op", [], {
          cause: new Error("fetch failed", { cause: new CgsAuthError(new Error("bad iss")) }),
        }),
        "op",
      ),
    ).toBe("forbidden");
  });
});
