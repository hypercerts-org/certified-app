// Streaming, byte-bounded request body reader for Route Handlers. Prevents
// chunked-encoding requests without Content-Length from buffering unbounded
// payloads in memory before a size check runs.
import "server-only";

export class PayloadTooLargeError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    super(`Request body exceeds ${maxBytes} bytes.`);
    this.name = "PayloadTooLargeError";
    this.maxBytes = maxBytes;
  }
}

/**
 * Reads `request`'s body as UTF-8 text while enforcing a hard `maxBytes` cap on
 * the raw byte stream. Rejects with `PayloadTooLargeError` as soon as the limit
 * is exceeded (without buffering the rest of the stream).
 */
export async function readTextBody(request: Request, maxBytes: number): Promise<string> {
  const header = request.headers.get("content-length");
  if (header !== null) {
    const declared = Number(header);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  const stream = request.body;
  if (!stream) return "";

  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PayloadTooLargeError(maxBytes);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}
