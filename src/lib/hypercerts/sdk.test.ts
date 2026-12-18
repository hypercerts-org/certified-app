import { XrpcResponseError } from "@atproto/lex";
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
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionUnavailableError } from "@/lib/auth/dal";
import { editFailureReason, isConflict, writeFailure } from "./sdk";

vi.mock("server-only", () => ({}));
const logError = vi.fn();
vi.mock("@/lib/log", () => ({ logError: (...args: unknown[]) => logError(...args) }));

afterEach(() => {
  vi.unstubAllEnvs();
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
