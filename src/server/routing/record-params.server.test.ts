import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Did } from "@/lib/records/identifiers";
import type { ActorCard } from "@/server/hypercerts/views";

const mocks = vi.hoisted(() => ({
  getActor: vi.fn(),
}));

vi.mock("@/server/hypercerts/queries", () => ({
  getActor: mocks.getActor,
}));

const { withAuthorHandle } = await import("./record-params");

const card = (did: Did, handle: string | null = null): ActorCard => ({
  did,
  handle,
  displayName: did,
  description: "",
  avatarUrl: null,
  isOrganization: false,
});

beforeEach(() => {
  mocks.getActor.mockReset();
});

describe("withAuthorHandle", () => {
  it("enriches a record's author with its handle from the API", async () => {
    mocks.getActor.mockResolvedValueOnce({ did: "did:plc:named", handle: "named.example" });

    expect(await withAuthorHandle(card("did:plc:named"))).toMatchObject({
      did: "did:plc:named",
      handle: "named.example",
    });
  });

  it("skips the lookup when the author card already has a handle", async () => {
    const existing = card("did:plc:named", "named.example");

    expect(await withAuthorHandle(existing)).toBe(existing);
    expect(mocks.getActor).not.toHaveBeenCalled();
  });

  it("keeps handle null when the account has no handle", async () => {
    mocks.getActor.mockResolvedValueOnce({ did: "did:plc:nameless", handle: null });

    expect(await withAuthorHandle(card("did:plc:nameless"))).toMatchObject({
      did: "did:plc:nameless",
      handle: null,
    });
  });

  it("falls back to handle null when the API fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getActor.mockRejectedValueOnce(new Error("API down"));

    expect(await withAuthorHandle(card("did:plc:down"))).toMatchObject({
      did: "did:plc:down",
      handle: null,
    });
  });
});
