// Public did:web document for the app's `#createdVia` record-signing key.
// 404 while signing is disabled, 500 when the configured key is malformed.
// Only the 200 is cacheable so a cached 404 cannot outlive the key being set.

import { connection } from "next/server";
import {
  getCreatedViaDidDocument,
  getCreatedViaSigner,
  INVALID_KEY_MESSAGE,
} from "@/server/hypercerts/write/created-via";
import { logError } from "@/server/telemetry/log";

export async function GET() {
  await connection();
  const signer = await getCreatedViaSigner();
  if (signer.status === "ready") {
    return Response.json(getCreatedViaDidDocument(signer), {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }
  if (signer.status === "invalid") {
    logError(INVALID_KEY_MESSAGE, "check CREATED_VIA_SIGNING_KEY");
  }
  return Response.json(
    { error: signer.status === "invalid" ? "Signing key misconfigured" : "Not found" },
    {
      status: signer.status === "invalid" ? 500 : 404,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
