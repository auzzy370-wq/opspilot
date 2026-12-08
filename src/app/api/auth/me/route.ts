import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuth } from "@/lib/auth/session";
import { ROLE_PERMISSIONS } from "@/lib/rbac";

export async function GET() {
  const auth = await getAuth();
  if (!auth) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const memberships = await prisma.membership.findMany({
    where: { userId: auth.userId },
    include: { organization: { select: { id: true, name: true } } },
  });
  return NextResponse.json({
    user: { id: auth.userId, email: auth.email, name: auth.name },
    organization: { id: auth.organizationId, name: auth.organizationName },
    role: auth.role,
    permissions: ROLE_PERMISSIONS[auth.role],
    organizations: memberships.map((m) => ({ ...m.organization, role: m.role })),
  });
}
