import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { getTicket, updateTicket } from "@/lib/tickets/service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "ticket:read");
    const { id } = await params;
    return NextResponse.json(await getTicket(auth.organizationId, id));
  } catch (err) {
    return errorResponse(err);
  }
}

const patchSchema = z
  .object({
    status: z.enum(["OPEN", "PENDING", "RESOLVED", "CLOSED"]).optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
    category: z.enum(["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"]).optional(),
    assigneeId: z.string().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No changes provided" });

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "ticket:update");
    const { id } = await params;
    const input = patchSchema.parse(await req.json());
    return NextResponse.json(await updateTicket(auth.organizationId, id, input, auth.userId));
  } catch (err) {
    return errorResponse(err);
  }
}
