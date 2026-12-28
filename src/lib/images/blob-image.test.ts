import { describe, expect, it } from "vitest";
import { blobCid, blobImageUrl, cdnImageUrl, resizedImageUrl } from "./blob-image";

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

// A record's author chooses the URL of an image given as one. A browser showing
// it loads it from that host, which then sees the address of everyone who
// opens the page: only the CDN, which serves every other image, may be asked.
describe("cdnImageUrl", () => {
  it("keeps a URL the image CDN serves", () => {
    const url = blobImageUrl("did:plc:abc", CID, "card");
    expect(cdnImageUrl(url)).toBe(url);
  });

  it("refuses every other host, and a URL that only looks like the CDN's", () => {
    for (const url of [
      "https://192.0.2.1/a.png",
      "https://192.0.2.1/https://cdn.bsky.app/img/a.png",
      "https://cdn.bsky.app@192.0.2.1/img/a.png",
      "https://cdn.bsky.app.example/img/a.png",
      "https://cdn.bsky.app:8443/img/a.png",
      `http://cdn.bsky.app/img/avatar/plain/did:plc:abc/${CID}@jpeg`,
    ]) {
      expect(cdnImageUrl(url)).toBeNull();
    }
    expect(cdnImageUrl(null)).toBeNull();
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
