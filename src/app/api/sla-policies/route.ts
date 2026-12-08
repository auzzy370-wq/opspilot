import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { DEFAULT_SLA_TARGETS } from "@/lib/sla/sla";

const PRIORITIES = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const;

export async function GET() {
  try {
    const auth = await requireAuth();
    const policies = await prisma.slaPolicy.findMany({ where: { organizationId: auth.organizationId } });
    const merged = PRIORITIES.map((priority) => {
      const p = policies.find((x) => x.priority === priority);
      return { priority, ...(p ? { firstResponseMinutes: p.firstResponseMinutes, resolutionMinutes: p.resolutionMinutes } : DEFAULT_SLA_TARGETS[priority]) };
    });
    return NextResponse.json(merged);
  } catch (err) {
    return errorResponse(err);
  }
}

const schema = z.object({
  priority: z.enum(PRIORITIES),
  firstResponseMinutes: z.number().int().min(1).max(60 * 24 * 30),
  resolutionMinutes: z.number().int().min(1).max(60 * 24 * 90),
});

export async function PUT(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "sla:manage");
    const input = schema.parse(await req.json());
    const policy = await prisma.slaPolicy.upsert({
      where: { organizationId_priority: { organizationId: auth.organizationId, priority: input.priority } },
      create: { organizationId: auth.organizationId, ...input },
      update: { firstResponseMinutes: input.firstResponseMinutes, resolutionMinutes: input.resolutionMinutes },
    });
    return NextResponse.json(policy);
  } catch (err) {
    return errorResponse(err);
  }
}
