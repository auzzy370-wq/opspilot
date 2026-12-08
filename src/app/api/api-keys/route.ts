import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { generateToken, hashToken } from "@/lib/auth/password";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";

export async function GET() {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "apikey:manage");
    const keys = await prisma.apiKey.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, prefix: true, lastUsedAt: true, revokedAt: true, createdAt: true },
    });
    return NextResponse.json(keys);
  } catch (err) {
    return errorResponse(err);
  }
}

const schema = z.object({ name: z.string().trim().min(1).max(100) });

export async function POST(req: Request) {
  try {
    const auth = await requireAuth();
    assertCan(auth.role, "apikey:manage");
    const { name } = schema.parse(await req.json());
    const raw = generateToken("opk_");
    const key = await prisma.apiKey.create({
      data: { organizationId: auth.organizationId, name, prefix: raw.slice(0, 10), keyHash: hashToken(raw) },
    });
    // The raw key is returned once and never stored.
    return NextResponse.json({ id: key.id, name, key: raw, prefix: key.prefix }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
