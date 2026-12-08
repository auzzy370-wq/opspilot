import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/http";
import { authenticateApiKey, inboundSchema, ingestInbound } from "@/lib/ingest/inbound";

export const dynamic = "force-dynamic";

/**
 * Public ingestion endpoint for email/webhook providers.
 * Auth: `Authorization: Bearer <api key>` (keys are created in Settings).
 */
export async function POST(req: Request) {
  try {
    const header = req.headers.get("authorization") ?? "";
    const rawKey = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : null;
    const key = await authenticateApiKey(rawKey);
    const raw = await req.json();
    const payload = inboundSchema.parse(raw);
    const result = await ingestInbound(key.organizationId, payload, raw);
    return NextResponse.json(result, { status: result.action === "created" ? 201 : 200 });
  } catch (err) {
    return errorResponse(err);
  }
}
