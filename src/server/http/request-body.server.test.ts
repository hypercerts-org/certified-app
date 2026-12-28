import { describe, expect, it } from "vitest";
import { PayloadTooLargeError, readTextBody } from "./request-body";

function chunkedRequest(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  let pulls = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (pulls >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(chunks[pulls++]);
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request("https://certified.app/test", {
    method: "POST",
    headers,
    body: stream,
    // @ts-expect-error undici duplex option for streaming Request bodies
    duplex: "half",
  });
  return {
    request,
    getPulls: () => pulls,
    isCancelled: () => cancelled,
  };
}

describe("readTextBody", () => {
  it("aborts chunked streams without Content-Length as soon as maxBytes is exceeded", async () => {
    const encoder = new TextEncoder();
    const chunks = Array.from({ length: 10 }, () => encoder.encode("a".repeat(1_000)));
    const { request, getPulls, isCancelled } = chunkedRequest(chunks);

    await expect(readTextBody(request, 2_500)).rejects.toBeInstanceOf(PayloadTooLargeError);
    // Must stop on the 3rd chunk (3,000 > 2,500), never draining all 10 chunks.
    expect(getPulls()).toBeLessThanOrEqual(4);
    expect(isCancelled()).toBe(true);
  });

  it("rejects immediately when Content-Length exceeds maxBytes without reading the stream", async () => {
    const encoder = new TextEncoder();
    const { request, getPulls } = chunkedRequest([encoder.encode("hello")], {
      "content-length": "999999",
    });

    await expect(readTextBody(request, 100)).rejects.toBeInstanceOf(PayloadTooLargeError);
    expect(getPulls()).toBe(0);
  });

  it("decodes multi-byte UTF-8 split across chunks up to exact maxBytes", async () => {
    const full = new TextEncoder().encode("café 🌍");
    // Split right in the middle of the 4-byte emoji.
    const part1 = full.subarray(0, full.byteLength - 2);
    const part2 = full.subarray(full.byteLength - 2);
    const { request } = chunkedRequest([part1, part2]);

    await expect(readTextBody(request, full.byteLength)).resolves.toBe("café 🌍");
  });

  it("returns an empty string when the request has no body stream", async () => {
    const request = new Request("https://certified.app/test", { method: "GET" });

    await expect(readTextBody(request, 100)).resolves.toBe("");
  });
});
