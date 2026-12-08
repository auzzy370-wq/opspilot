import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/auth/password";
import { requireAuth, SESSION_COOKIE } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";

const schema = z.object({ organizationId: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const auth = await requireAuth();
    const { organizationId } = schema.parse(await req.json());
    const membership = await prisma.membership.findUnique({
      where: { userId_organizationId: { userId: auth.userId, organizationId } },
    });
    if (!membership) return NextResponse.json({ error: "Not a member of that organization" }, { status: 403 });
    const token = (await cookies()).get(SESSION_COOKIE)!.value;
    await prisma.session.update({ where: { tokenHash: hashToken(token) }, data: { activeOrganizationId: organizationId } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
