import { describe, expect, it } from "vitest";
import { blobCid, blobImageUrl, resizedImageUrl } from "./blob-image";

const CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const CID_V0 = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";

describe("blobCid", () => {
  it("reads a CID from each form a blob reference takes", () => {
    expect(blobCid({ ref: CID })).toBe(CID);
    expect(blobCid({ ref: CID_V0 })).toBe(CID_V0);
    expect(blobCid({ ref: { $link: CID } })).toBe(CID);
    expect(blobCid({ ref: { "/": CID } })).toBe(CID);
    expect(blobCid({ ref: { toString: () => CID } })).toBe(CID);
  });

  it("refuses junk", () => {
    expect(blobCid(null)).toBeNull();
    expect(blobCid({ ref: {} })).toBeNull();
    expect(blobCid({ ref: "not-a-cid" })).toBeNull();
  });

  // Records are written by anyone, and their Lexicon doesn't check a value of a
  // `$type` it doesn't name. A `ref` that can't be made text (`{ "toString": 1 }`
  // in a record's JSON) is junk like any other: an error here fails every page
  // that shows the record.
  it("refuses a ref that can't be made text, without throwing", () => {
    expect(blobCid({ ref: { toString: 1 } })).toBeNull();
    expect(blobCid({ ref: { toString: 1, valueOf: 1 } })).toBeNull();
    expect(blobCid({ ref: [{ toString: 1 }] })).toBeNull();
  });
});

describe("blobImageUrl", () => {
  it("asks the image CDN for the size shown", () => {
    expect(blobImageUrl("did:plc:abc", CID, "thumbnail")).toBe(
      `https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(blobImageUrl("did:plc:abc", CID, "avatar")).toBe(
      `https://cdn.bsky.app/img/avatar/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(blobImageUrl("did:plc:abc", CID, "card")).toBe(
      `https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(blobImageUrl("did:plc:abc", CID, "banner")).toBe(
      `https://cdn.bsky.app/img/banner/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(blobImageUrl("did:plc:abc", CID, "full")).toBe(
      `https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/${CID}@jpeg`,
    );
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
