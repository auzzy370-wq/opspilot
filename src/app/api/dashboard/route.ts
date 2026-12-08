import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { getKpis } from "@/lib/kpi/metrics";

const schema = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });

export async function GET(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "dashboard:read");
    const { days } = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
    return NextResponse.json(await getKpis(auth.organizationId, days));
  } catch (err) {
    return errorResponse(err);
  }
}
