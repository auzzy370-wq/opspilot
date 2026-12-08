import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { DEFAULT_SLA_TARGETS } from "@/lib/sla/sla";

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().max(200),
  password: z.string().min(8).max(200),
  organizationName: z.string().trim().min(1).max(100),
});

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "org";
  return `${base}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function POST(req: Request) {
  try {
    const input = schema.parse(await req.json());
    const email = input.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });

    const passwordHash = await hashPassword(input.password);
    const { user, org } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email, name: input.name, passwordHash } });
      const org = await tx.organization.create({
        data: {
          name: input.organizationName,
          slug: slugify(input.organizationName),
          slaPolicies: {
            create: Object.entries(DEFAULT_SLA_TARGETS).map(([priority, t]) => ({
              priority: priority as keyof typeof DEFAULT_SLA_TARGETS,
              ...t,
            })),
          },
        },
      });
      await tx.membership.create({ data: { userId: user.id, organizationId: org.id, role: "OWNER" } });
      return { user, org };
    });

    const session = await createSession(user.id, org.id);
    const res = NextResponse.json({ user: { id: user.id, email, name: user.name }, organization: { id: org.id, name: org.name } }, { status: 201 });
    res.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
