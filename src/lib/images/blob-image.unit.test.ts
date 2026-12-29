import { describe, expect, it } from "vitest";
import { getBlobCid, getBlobImageUrl, getResizedImageUrl } from "./blob-image";

const CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const CID_V0 = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";

describe("getBlobCid", () => {
  it("reads a CID from each form a blob reference takes", () => {
    expect(getBlobCid({ ref: CID })).toBe(CID);
    expect(getBlobCid({ ref: CID_V0 })).toBe(CID_V0);
    expect(getBlobCid({ ref: { $link: CID } })).toBe(CID);
    expect(getBlobCid({ ref: { "/": CID } })).toBe(CID);
    expect(getBlobCid({ ref: { toString: () => CID } })).toBe(CID);
  });

  it("refuses junk", () => {
    expect(getBlobCid(null)).toBeNull();
    expect(getBlobCid({ ref: {} })).toBeNull();
    expect(getBlobCid({ ref: "not-a-cid" })).toBeNull();
  });

  // Records are written by anyone, and their Lexicon doesn't check a value of a
  // `$type` it doesn't name. A `ref` that can't be made text (`{ "toString": 1 }`
  // in a record's JSON) is junk like any other: an error here fails every page
  // that shows the record.
  it("refuses a ref that can't be made text, without throwing", () => {
    expect(getBlobCid({ ref: { toString: 1 } })).toBeNull();
    expect(getBlobCid({ ref: { toString: 1, valueOf: 1 } })).toBeNull();
    expect(getBlobCid({ ref: [{ toString: 1 }] })).toBeNull();
  });
});

describe("getBlobImageUrl", () => {
  it("asks the image CDN for the size shown", () => {
    expect(getBlobImageUrl("did:plc:abc", CID, "thumbnail")).toBe(
      `https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(getBlobImageUrl("did:plc:abc", CID, "avatar")).toBe(
      `https://cdn.bsky.app/img/avatar/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(getBlobImageUrl("did:plc:abc", CID, "card")).toBe(
      `https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(getBlobImageUrl("did:plc:abc", CID, "banner")).toBe(
      `https://cdn.bsky.app/img/banner/plain/did:plc:abc/${CID}@jpeg`,
    );
    expect(getBlobImageUrl("did:plc:abc", CID, "full")).toBe(
      `https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:abc/${CID}@jpeg`,
    );
  });
});

describe("getResizedImageUrl", () => {
  // A share image shows a banner or badge icon whole; their own sizes crop it.
  it("asks for the same image at another size", () => {
    expect(getResizedImageUrl(getBlobImageUrl("did:plc:abc", CID, "banner"), "card")).toBe(
      getBlobImageUrl("did:plc:abc", CID, "card"),
    );
    expect(getResizedImageUrl(getBlobImageUrl("did:plc:abc", CID, "thumbnail"), "card")).toBe(
      getBlobImageUrl("did:plc:abc", CID, "card"),
    );
  });

  it("leaves an image given as an outside URL as it is", () => {
    expect(getResizedImageUrl("https://example.org/banner.png", "card")).toBe(
      "https://example.org/banner.png",
    );
    expect(getResizedImageUrl(null, "card")).toBeNull();
  });
});
