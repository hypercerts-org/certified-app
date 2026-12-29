import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { FIXED_NOW_ISO } from "@test/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";

const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/telemetry/log", () => ({ logError }));

import { getCgsErrorMessage, isUnknownCgsOutcome } from "@/server/groups/cgs-messages";
import {
  acceptOwnershipTransfer,
  CgsAuthError,
  cancelOwnershipTransfer,
  deleteGroup,
  fetchGroupAuditLog,
  getOwnershipTransferStatus,
  hasCgsAuthError,
  importGroup,
  proposeOwnershipTransfer,
  registerGroup,
} from "./cgs";

const USER = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const ORG = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const MEMBER = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";
const EXPIRES_ISO = "2026-06-22T12:00:00.000Z";

function makeJwt(payload: Record<string, unknown>, sig = "sig") {
  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256K" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.${sig}`;
}

/** A session whose PDS mints service-auth JWTs, recording each request. */
function fakeSession({
  refuse = false,
  tokenFor,
}: {
  refuse?: boolean;
  tokenFor?: (url: URL, n: number) => string;
} = {}) {
  const minted: URL[] = [];
  let n = 0;
  const session = {
    did: USER,
    fetchHandler: async (path: string) => {
      const url = new URL(path, "https://pds.example");
      minted.push(url);
      if (refuse) return Response.json({ error: "AuthRequired" }, { status: 401 });
      const idx = ++n;
      const token =
        tokenFor?.(url, idx) ??
        makeJwt(
          {
            iss: USER,
            aud: url.searchParams.get("aud"),
            lxm: url.searchParams.get("lxm"),
          },
          `sig-${idx}`,
        );
      return Response.json({ token });
    },
  } as unknown as OAuthSession;
  return { session, minted };
}

describe("CGS direct client", () => {
  const requests: Request[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    requests.length = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Response.json({});
    });
  });

  it("registers a group with the bare CGS DID as aud and a single-method token", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return Response.json({
        groupDid: ORG,
        handle: "forest.certified.one",
        accountPassword: "pw",
      });
    });

    const { session, minted } = fakeSession();
    expect(await registerGroup(session, { handle: "forest.certified.one" })).toMatchObject({
      groupDid: ORG,
      handle: "forest.certified.one",
    });

    expect(minted).toHaveLength(1);
    expect(minted[0]?.searchParams.get("aud")).toBe("did:web:groups.certified.app");
    expect(minted[0]?.searchParams.get("lxm")).toBe("app.certified.group.register");

    const expectedToken = makeJwt(
      {
        iss: USER,
        aud: "did:web:groups.certified.app",
        lxm: "app.certified.group.register",
      },
      "sig-1",
    );
    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${expectedToken}`);
    const url = new URL(requests[0]?.url ?? "");
    expect(url.origin + url.pathname).toBe(
      "https://groups.certified.app/xrpc/app.certified.group.register",
    );
  });

  it.each([
    [
      "wrong issuer",
      makeJwt({
        iss: MEMBER,
        aud: "did:web:groups.certified.app",
        lxm: "app.certified.group.register",
      }),
    ],
    [
      "wrong audience",
      makeJwt({
        iss: USER,
        aud: "did:web:other.example",
        lxm: "app.certified.group.register",
      }),
    ],
    [
      "wrong lxm",
      makeJwt({
        iss: USER,
        aud: "did:web:groups.certified.app",
        lxm: "app.certified.group.destroy",
      }),
    ],
    ["malformed JWT", "not-a-jwt"],
  ])("refuses a service-auth token with %s without calling CGS", async (_reason, badToken) => {
    const { session } = fakeSession({ tokenFor: () => badToken });
    const err = await registerGroup(session, { handle: "forest.certified.one" }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(CgsAuthError);
    expect(requests).toHaveLength(0);
    expect(logError).toHaveBeenCalledOnce();
  });

  it("reports a token refused by the PDS (401) as CgsAuthError without calling CGS", async () => {
    const { session, minted } = fakeSession({ refuse: true });
    const err = await registerGroup(session, { handle: "forest.certified.one" }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(CgsAuthError);
    expect((err as Error).message).toContain("AuthRequired");
    expect(minted).toHaveLength(1);
    expect(requests).toHaveLength(0);
  });

  it("calls import, audit.query, ownershipTransfer, and destroy endpoints with matching lxm", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      const path = new URL(request.url).pathname;
      if (path.endsWith("group.import")) {
        return Response.json({ groupDid: USER, handle: "alice.certified.one" });
      }
      if (path.endsWith("group.destroy")) {
        return Response.json({ groupDid: ORG });
      }
      if (path.endsWith("audit.query")) {
        return Response.json({
          entries: [
            {
              id: "1",
              actorDid: USER,
              action: "member.add",
              result: "permitted",
              createdAt: FIXED_NOW_ISO,
            },
          ],
        });
      }
      if (path.endsWith("ownershipTransfer.status")) {
        return Response.json({ groupDid: ORG, pending: false });
      }
      if (path.endsWith("ownershipTransfer.propose")) {
        return Response.json({
          groupDid: ORG,
          proposedOwner: MEMBER,
          proposedBy: USER,
          createdAt: FIXED_NOW_ISO,
          expiresAt: EXPIRES_ISO,
        });
      }
      if (path.endsWith("ownershipTransfer.accept")) {
        return Response.json({
          groupDid: ORG,
          owner: MEMBER,
          previousOwner: USER,
          updatedAt: FIXED_NOW_ISO,
        });
      }
      if (path.endsWith("ownershipTransfer.cancel")) {
        return Response.json({ groupDid: ORG, cancelled: true });
      }
      return Response.json({});
    });

    const { session, minted } = fakeSession();
    expect(await importGroup(session, { appPassword: "pw" })).toEqual({
      groupDid: USER,
      handle: "alice.certified.one",
    });
    expect(await fetchGroupAuditLog(session, ORG)).toMatchObject({
      entries: [{ id: "1", action: "member.add", result: "permitted" }],
    });
    expect(await getOwnershipTransferStatus(session, ORG)).toMatchObject({ pending: false });
    await proposeOwnershipTransfer(session, ORG, MEMBER);
    await acceptOwnershipTransfer(session, ORG);
    await cancelOwnershipTransfer(session, ORG);
    await deleteGroup(session, ORG);

    expect(minted.map((url) => url.searchParams.get("lxm"))).toEqual([
      "app.certified.group.import",
      "app.certified.group.audit.query",
      "app.certified.group.ownershipTransfer.status",
      "app.certified.group.ownershipTransfer.propose",
      "app.certified.group.ownershipTransfer.accept",
      "app.certified.group.ownershipTransfer.cancel",
      "app.certified.group.destroy",
    ]);
    for (const url of minted) {
      expect(url.searchParams.get("aud")).toBe("did:web:groups.certified.app");
    }
    const destroyReq = requests.at(-1);
    expect(new URL(destroyReq?.url ?? "").searchParams.get("repo")).toBe(ORG);
  });
});

describe("getCgsErrorMessage and CgsAuthError unwrapping", () => {
  it("ignores prototype keys in specific error map and does not reflect unmapped 4xx upstream messages", () => {
    const makeErr = (status: number, error: string, message: string): XrpcResponseError =>
      Object.defineProperties(Object.create(XrpcResponseError.prototype), {
        status: { value: status },
        error: { value: error },
        message: { value: message },
      });

    const protoErr = makeErr(400, "toString", "Internal SQL stack trace");
    expect(getCgsErrorMessage(protoErr, "Could not update group.", { Conflict: "Taken." })).toBe(
      "Could not update group.",
    );

    const unmappedErr = makeErr(400, "InvalidRequest", "raw upstream error detail");
    expect(getCgsErrorMessage(unmappedErr, "Could not update group.", { Conflict: "Taken." })).toBe(
      "Could not update group.",
    );

    const mappedErr = makeErr(409, "Conflict", "raw upstream message");
    expect(getCgsErrorMessage(mappedErr, "Could not update group.", { Conflict: "Taken." })).toBe(
      "Taken.",
    );
  });

  it("unwraps a 2-level nested CgsAuthError inside WriteOutcomeUnknownError as a definite failure", () => {
    const wrapped = new WriteOutcomeUnknownError("group op", [], {
      cause: new Error("fetch failed", { cause: new CgsAuthError(new Error("bad iss")) }),
    });

    expect(hasCgsAuthError(wrapped)).toBe(true);
    expect(isUnknownCgsOutcome(wrapped)).toBe(false);
    expect(getCgsErrorMessage(wrapped, "Could not update group.")).toBe("Could not update group.");
  });
});
