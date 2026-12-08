import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { getTicket } from "@/lib/tickets/service";
import { enqueue, JOB_TYPES } from "@/lib/queue/queue";
import { prisma } from "@/lib/db";

/** Queue a fresh AI triage for a ticket (e.g. after the customer adds detail). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "ticket:update");
    const { id } = await params;
    await getTicket(auth.organizationId, id); // 404 if not in this org
    const job = await enqueue(prisma, JOB_TYPES.TRIAGE_TICKET, { ticketId: id }, { organizationId: auth.organizationId });
    return NextResponse.json({ jobId: job.id, status: job.status }, { status: 202 });
  } catch (err) {
    return errorResponse(err);
  }
}
