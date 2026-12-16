import { expect, it, vi } from "vitest";
import type { ActorCard } from "@/lib/hypercerts/views";

vi.mock("@/lib/hypercerts/queries", () => ({}));
vi.mock("@/lib/identity", () => ({
  getHandle: async (did: string) => (did === "did:plc:named" ? "named.example" : null),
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

it("gives a record's author its handle, and keeps the DID when it has none", async () => {
  expect(await withAuthorHandle(card("did:plc:named"))).toMatchObject({
    did: "did:plc:named",
    handle: "named.example",
  });
  expect(await withAuthorHandle(card("did:plc:nameless"))).toMatchObject({ handle: null });
});
