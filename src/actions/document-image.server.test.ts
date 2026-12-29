// Uploading a picture for a description: the size a description may hold, and
// where the picture goes. Who may upload is in record-access.server.test.ts.

import { parseCid } from "@atproto/lex";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getOAuthSession: vi.fn(), uploadBlob: vi.fn() }));

vi.mock("@/server/auth/dal", () => ({
  getOAuthSession: () => mocks.getOAuthSession(),
  SessionUnavailableError: class SessionUnavailableError extends Error {},
}));
vi.mock("@/server/groups/cgs-members", () => ({ isMember: async () => true }));
vi.mock("@/server/http/rate-limit", () => ({ consumeRateLimit: async () => true }));
vi.mock("@/server/hypercerts/write/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/hypercerts/write/sdk")>()),
  getSdkContext: async () => ({}),
}));
vi.mock("@hypercerts-org/sdk/blob", () => ({
  uploadBlob: (...args: unknown[]) => mocks.uploadBlob(...args),
}));

import { uploadDocumentImage } from "./document-image";

const USER = "did:plc:user11111111111111111111";
const ORG = "did:plc:org111111111111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOAuthSession.mockResolvedValue({ did: USER });
});

it("uploads a picture to the organization it is for", async () => {
  const cid = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
  const stored = { $type: "blob", mimeType: "image/png", size: 4 };
  mocks.uploadBlob.mockResolvedValueOnce({ ...stored, ref: parseCid(cid) });
  const file = new File([new Uint8Array(4)], "diagram.png", { type: "image/png" });

  expect(await uploadDocumentImage(ORG, file)).toEqual({
    ok: true,
    blob: { ...stored, ref: { $link: cid } },
  });
  expect(mocks.uploadBlob).toHaveBeenCalledExactlyOnceWith({}, file, { repo: ORG });
});

// A description that holds a bigger picture couldn't be published.
it("refuses what isn't a picture of 1 MB or less, before reading the session", async () => {
  for (const file of ["x", new Blob([new Uint8Array(1_000_001)])]) {
    expect(await uploadDocumentImage(USER, file as never)).toEqual({
      ok: false,
      reason: "invalid",
      message: "Embedded images must be 1 MB or smaller.",
    });
  }
  expect(mocks.getOAuthSession).not.toHaveBeenCalled();
});
