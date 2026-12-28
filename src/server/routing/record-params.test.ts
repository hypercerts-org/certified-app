import { expect, it, vi } from "vitest";
import type { ActorCard } from "@/server/hypercerts/views";

vi.mock("@/server/hypercerts/queries", () => ({
  getActor: async (did: string) => {
    if (did === "did:plc:down") throw new Error("API down");
    return { did, handle: did === "did:plc:named" ? "named.example" : null };
  },
}));

const { withAuthorHandle } = await import("./record-params");

const card = (did: string): ActorCard => ({
  did,
  handle: null,
  displayName: did,
  description: "",
  avatarUrl: null,
  isOrganization: false,
});

it("gives a record's author its handle, and keeps the DID when it has none or the API fails", async () => {
  expect(await withAuthorHandle(card("did:plc:named"))).toMatchObject({
    did: "did:plc:named",
    handle: "named.example",
  });
  expect(await withAuthorHandle(card("did:plc:nameless"))).toMatchObject({ handle: null });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await withAuthorHandle(card("did:plc:down"))).toMatchObject({ handle: null });
  expect(logged).toHaveBeenCalledWith(
    "[record] author handle failed",
    expect.objectContaining({ did: "did:plc:down" }),
  );
});
