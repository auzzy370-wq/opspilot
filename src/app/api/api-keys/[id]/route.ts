import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "apikey:manage");
    const { id } = await params;
    const result = await prisma.apiKey.updateMany({
      where: { id, organizationId: auth.organizationId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) return NextResponse.json({ error: "API key not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
