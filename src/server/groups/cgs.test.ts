import { XrpcResponseError } from "@atproto/lex";
import type { OAuthSession } from "@atproto/oauth-client-node";
import { WriteOutcomeUnknownError } from "@hypercerts-org/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cgsErrorMessage, isUnknownCgsOutcome } from "@/server/groups/cgs-messages";
import {
  acceptOwnershipTransfer,
  CgsAuthError,
  cancelOwnershipTransfer,
  destroyGroup,
  getOwnershipTransferStatus,
  hasCgsAuthError,
  importGroup,
  proposeOwnershipTransfer,
  queryGroupAuditLog,
  registerGroup,
} from "./cgs";

const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/telemetry/log", () => ({ logError }));

const user = "did:plc:ewvi7nxzyoun6zhxrhs64oiz";
const org = "did:plc:aaaaaaaaaaaaaaaaaaaaaaaa";
const memberOf = "did:plc:bbbbbbbbbbbbbbbbbbbbbbbb";

function makeJwt(payload: Record<string, unknown>, sig = "sig") {
  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256K" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.${sig}`;
}

/** A session whose PDS mints valid service-auth JWTs, recording each request. */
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
    did: user,
    fetchHandler: async (path: string) => {
      const url = new URL(path, "https://pds.example");
      minted.push(url);
      if (refuse) return Response.json({ error: "AuthRequired" }, { status: 401 });
      const idx = ++n;
      const token =
        tokenFor?.(url, idx) ??
        makeJwt(
          {
            iss: user,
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

describe("CGS calls", () => {
  const requests: Request[] = [];

  beforeEach(() => {
    requests.length = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Response.json({});
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("registers a group with the bare CGS DID as aud and a single-method token", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      return Response.json({
        groupDid: org,
        handle: "forest.certified.one",
        accountPassword: "pw",
      });
    });

    const { session, minted } = fakeSession();
    expect(await registerGroup(session, { handle: "forest.certified.one" })).toMatchObject({
      groupDid: org,
      handle: "forest.certified.one",
    });
    expect(minted).toHaveLength(1);
    expect(new URL(minted[0]?.href ?? "").searchParams.get("aud")).toBe(
      "did:web:groups.certified.app",
    );
    expect(new URL(minted[0]?.href ?? "").searchParams.get("lxm")).toBe(
      "app.certified.group.register",
    );
    const expectedToken = makeJwt(
      {
        iss: user,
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

  it("refuses a service-auth token from another issuer, wrong audience, wrong lxm, or malformed JWT without calling CGS", async () => {
    const cases = [
      makeJwt({
        iss: memberOf,
        aud: "did:web:groups.certified.app",
        lxm: "app.certified.group.register",
      }),
      makeJwt({
        iss: user,
        aud: "did:web:other.example",
        lxm: "app.certified.group.register",
      }),
      makeJwt({
        iss: user,
        aud: "did:web:groups.certified.app",
        lxm: "app.certified.group.destroy",
      }),
      "not-a-jwt",
    ];
    for (const badToken of cases) {
      requests.length = 0;
      logError.mockClear();
      const { session } = fakeSession({ tokenFor: () => badToken });
      const err = await registerGroup(session, { handle: "forest.certified.one" }).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(CgsAuthError);
      expect(requests).toHaveLength(0);
      // The user is only told to try again, so the log is where this shows.
      expect(logError).toHaveBeenCalledOnce();
    }
  });

  it("reports a token the PDS refused as CgsAuthError, without calling CGS", async () => {
    const { session, minted } = fakeSession({ refuse: true });
    const err = await registerGroup(session, { handle: "forest.certified.one" }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(CgsAuthError);
    expect((err as Error).message).toContain("AuthRequired");
    expect(minted).toHaveLength(1);
    expect(requests).toHaveLength(0);
  });

  it("calls import, destroy, audit.query, and ownershipTransfer endpoints with matching lxm", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      const path = new URL(request.url).pathname;
      if (path.endsWith("group.import")) {
        return Response.json({ groupDid: user, handle: "alice.certified.one" });
      }
      if (path.endsWith("group.destroy")) {
        return Response.json({ groupDid: org });
      }
      if (path.endsWith("audit.query")) {
        return Response.json({
          entries: [
            {
              id: "1",
              actorDid: user,
              action: "member.add",
              result: "permitted",
              createdAt: "2026-11-26T00:00:00.000Z",
            },
          ],
        });
      }
      if (path.endsWith("ownershipTransfer.status")) {
        return Response.json({ groupDid: org, pending: false });
      }
      if (path.endsWith("ownershipTransfer.propose")) {
        return Response.json({
          groupDid: org,
          proposedOwner: memberOf,
          proposedBy: user,
          createdAt: "2026-11-26T00:00:00.000Z",
          expiresAt: "2026-12-03T00:00:00.000Z",
        });
      }
      if (path.endsWith("ownershipTransfer.accept")) {
        return Response.json({
          groupDid: org,
          owner: memberOf,
          previousOwner: user,
          updatedAt: "2026-11-26T00:00:00.000Z",
        });
      }
      if (path.endsWith("ownershipTransfer.cancel")) {
        return Response.json({ groupDid: org, cancelled: true });
      }
      return Response.json({});
    });

    const { session, minted } = fakeSession();
    expect(await importGroup(session, { appPassword: "pw" })).toEqual({
      groupDid: user,
      handle: "alice.certified.one",
    });
    expect(await queryGroupAuditLog(session, org)).toMatchObject({
      entries: [{ id: "1", action: "member.add", result: "permitted" }],
    });
    expect(await getOwnershipTransferStatus(session, org)).toMatchObject({ pending: false });
    await proposeOwnershipTransfer(session, org, memberOf);
    await acceptOwnershipTransfer(session, org);
    await cancelOwnershipTransfer(session, org);
    await destroyGroup(session, org);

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
    // destroy passes repo as a query param (its lexicon has no input body).
    const destroyReq = requests.at(-1);
    expect(new URL(destroyReq?.url ?? "").searchParams.get("repo")).toBe(org);
  });

  describe("cgsErrorMessage", () => {
    it("ignores prototype keys in specific error map and does not reflect unmapped 4xx upstream messages", () => {
      const makeErr = (status: number, error: string, message: string) =>
        Object.defineProperties(Object.create(XrpcResponseError.prototype), {
          status: { value: status },
          error: { value: error },
          message: { value: message },
        });

      const protoErr = makeErr(400, "toString", "Internal SQL stack trace");
      expect(cgsErrorMessage(protoErr, "Could not update group.", { Conflict: "Taken." })).toBe(
        "Could not update group.",
      );

      const unmappedErr = makeErr(400, "InvalidRequest", "raw upstream error detail");
      expect(cgsErrorMessage(unmappedErr, "Could not update group.", { Conflict: "Taken." })).toBe(
        "Could not update group.",
      );

      const mappedErr = makeErr(409, "Conflict", "raw upstream message");
      expect(cgsErrorMessage(mappedErr, "Could not update group.", { Conflict: "Taken." })).toBe(
        "Taken.",
      );
    });

    it("treats a 2-level wrapped CgsAuthError inside WriteOutcomeUnknownError as a definite failure, not an unknown outcome", () => {
      const wrapped = new WriteOutcomeUnknownError("group op", [], {
        cause: new Error("fetch failed", { cause: new CgsAuthError(new Error("bad iss")) }),
      });

      expect(hasCgsAuthError(wrapped)).toBe(true);
      expect(isUnknownCgsOutcome(wrapped)).toBe(false);
      expect(cgsErrorMessage(wrapped, "Could not update group.")).toBe("Could not update group.");
    });
  });
});
