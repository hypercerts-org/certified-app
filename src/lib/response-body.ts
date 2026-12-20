// Streaming, byte-bounded response body reader shared by server-side fetchers
// (OG image asset loading and public website design extraction). Mirrors
// `src/lib/request-body.ts`.

/** Cancels an unused response stream so the underlying socket can be reused. */
export async function cancelBody(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

async function readStreamBytes(
  res: Response,
  maxBytes: number,
  truncate: boolean,
): Promise<ArrayBuffer | null> {
  if (maxBytes <= 0) {
    await cancelBody(res);
    return null;
  }

  if (!truncate) {
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > maxBytes) {
      await cancelBody(res);
      return null;
    }
  }

  if (!res.body) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return null;
    if (buf.byteLength <= maxBytes) return buf;
    return truncate ? buf.slice(0, maxBytes) : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - total;
      if (truncate && value.byteLength >= remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      if (!truncate && value.byteLength > remaining) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

/** Reads a response body up to `maxBytes`, aborting and returning `null` if exceeded. */
export async function readBoundedBytes(
  res: Response,
  maxBytes: number,
): Promise<ArrayBuffer | null> {
  return readStreamBytes(res, maxBytes, false);
}

/**
 * Reads up to the first `maxBytes` of a response body and cancels the rest.
 * Unlike `readBoundedBytes`, oversized documents (such as large Framer or
 * WordPress HTML pages) succeed with their prefix instead of returning `null`.
 */
export async function readPrefixBytes(
  res: Response,
  maxBytes: number,
): Promise<ArrayBuffer | null> {
  return readStreamBytes(res, maxBytes, true);
}
