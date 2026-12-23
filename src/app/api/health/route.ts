import { connection } from "next/server";
import { PRIVATE_NO_STORE_HEADERS } from "@/server/http/api-response";

/** Lightweight liveness probe for container hosts (Railway, Docker, etc.). */
export async function GET() {
  await connection();
  return Response.json({ ok: true }, { headers: PRIVATE_NO_STORE_HEADERS });
}
