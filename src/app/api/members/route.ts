import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";

export async function GET() {
  try {
    const auth = await requireAuth();
    const members = await prisma.membership.findMany({
      where: { organizationId: auth.organizationId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(members.map((m) => ({ ...m.user, role: m.role, membershipId: m.id })));
  } catch (err) {
    return errorResponse(err);
  }
}

const addSchema = z.object({
  email: z.email(),
  name: z.string().trim().min(1).max(100),
  role: z.enum(["ADMIN", "AGENT", "VIEWER"]),
  /** Temporary password for the new teammate (demo-friendly; no email service required). */
  password: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "member:manage");
    const input = addSchema.parse(await req.json());
    const email = input.email.toLowerCase();

    const member = await prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { email } });
      if (!user) {
        user = await tx.user.create({ data: { email, name: input.name, passwordHash: await hashPassword(input.password) } });
      }
      const existing = await tx.membership.findUnique({
        where: { userId_organizationId: { userId: user.id, organizationId: auth.organizationId } },
      });
      if (existing) {
        const e = new Error("User is already a member") as Error & { status: number };
        e.status = 409;
        throw e;
      }
      await tx.membership.create({ data: { userId: user.id, organizationId: auth.organizationId, role: input.role } });
      await tx.auditLog.create({
        data: { organizationId: auth.organizationId, actorId: auth.userId, action: "member.added", entityType: "user", entityId: user.id, metadata: { role: input.role } },
      });
      return { id: user.id, email, name: user.name, role: input.role };
    });
    return NextResponse.json(member, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
