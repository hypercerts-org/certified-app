// Streaming, byte-bounded response body reader shared by server-side fetchers
// (OG image asset loading and public website design extraction). Mirrors
// `src/lib/request-body.ts`.

/** Cancels an unused response stream so the underlying socket can be reused. */
export async function cancelBody(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => {});
}

/** Reads a response body up to `maxBytes`, aborting early if exceeded. */
export async function readBoundedBytes(
  res: Response,
  maxBytes: number,
): Promise<ArrayBuffer | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await cancelBody(res);
    return null;
  }

  if (!res.body) {
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : null;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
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
