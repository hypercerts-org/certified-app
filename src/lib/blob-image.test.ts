import { describe, expect, it } from "vitest";
import { blobCid, blobImageUrl } from "./blob-image";

const CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";

describe("blobCid", () => {
  it("reads a CID from each form a blob reference takes", () => {
    expect(blobCid({ ref: CID })).toBe(CID);
    expect(blobCid({ ref: { $link: CID } })).toBe(CID);
    expect(blobCid({ ref: { "/": CID } })).toBe(CID);
    expect(blobCid({ ref: { toString: () => CID } })).toBe(CID);
  });

  it("refuses junk", () => {
    expect(blobCid(null)).toBeNull();
    expect(blobCid({ ref: {} })).toBeNull();
    expect(blobCid({ ref: "not-a-cid" })).toBeNull();
  });
});

describe("blobImageUrl", () => {
  it("asks the image CDN for the size shown", () => {
    expect(blobImageUrl("did:plc:abc", CID, "card")).toBe(
      `https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(blobImageUrl("did:plc:abc", CID, "full")).toContain("/img/feed_fullsize/");
  });
});
