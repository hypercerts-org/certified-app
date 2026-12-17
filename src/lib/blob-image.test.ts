import { describe, expect, it } from "vitest";
import { blobCid, blobImageUrl, resizedImageUrl } from "./blob-image";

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

describe("resizedImageUrl", () => {
  // A share image shows a banner or badge icon whole; their own sizes crop it.
  it("asks for the same image at another size", () => {
    expect(resizedImageUrl(blobImageUrl("did:plc:abc", CID, "banner"), "card")).toBe(
      blobImageUrl("did:plc:abc", CID, "card"),
    );
    expect(resizedImageUrl(blobImageUrl("did:plc:abc", CID, "thumbnail"), "card")).toBe(
      blobImageUrl("did:plc:abc", CID, "card"),
    );
  });

  it("leaves an image given as an outside URL as it is", () => {
    expect(resizedImageUrl("https://example.org/banner.png", "card")).toBe(
      "https://example.org/banner.png",
    );
    expect(resizedImageUrl(null, "card")).toBeNull();
  });
});
