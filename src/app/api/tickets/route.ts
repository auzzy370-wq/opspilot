import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { createTicket, listTickets } from "@/lib/tickets/service";

const listSchema = z.object({
  status: z.enum(["OPEN", "PENDING", "RESOLVED", "CLOSED"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  category: z.enum(["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"]).optional(),
  assigneeId: z.string().optional(),
  q: z.string().max(200).optional(),
  sla: z.enum(["breached", "at_risk"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export async function GET(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "ticket:read");
    const params = Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== ""));
    const { page, pageSize, ...filters } = listSchema.parse(params);
    const result = await listTickets(auth.organizationId, filters, page, pageSize);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

const createSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20_000),
  customerEmail: z.email(),
  customerName: z.string().max(200).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "ticket:create");
    const input = createSchema.parse(await req.json());
    const ticket = await createTicket({ ...input, organizationId: auth.organizationId, actorId: auth.userId });
    return NextResponse.json(ticket, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
