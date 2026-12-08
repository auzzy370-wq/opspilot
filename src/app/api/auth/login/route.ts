import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";

const schema = z.object({ email: z.email(), password: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const input = schema.parse(await req.json());
    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
      include: { memberships: { orderBy: { createdAt: "asc" }, take: 1 } },
    });
    // Same error for unknown email and wrong password, to avoid account enumeration.
    const ok = user ? await verifyPassword(input.password, user.passwordHash) : false;
    if (!user || !ok || user.memberships.length === 0) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }
    const session = await createSession(user.id, user.memberships[0].organizationId);
    const res = NextResponse.json({ user: { id: user.id, email: user.email, name: user.name } });
    res.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
