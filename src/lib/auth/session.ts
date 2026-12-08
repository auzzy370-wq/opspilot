import { cookies } from "next/headers";
import type { Role } from "@prisma/client";
import { prisma } from "../db";
import { generateToken, hashToken } from "./password";
import { UnauthorizedError } from "../ingest/inbound";

export const SESSION_COOKIE = "opspilot_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60_000;

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  organizationName: string;
  role: Role;
}

export async function createSession(userId: string, activeOrganizationId: string) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({
    data: { tokenHash: hashToken(token), userId, activeOrganizationId, expiresAt },
  });
  return { token, expiresAt };
}

export async function destroySession(token: string) {
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/** Resolve a session token to the user + active organization + role. */
export async function resolveSession(token: string | undefined): Promise<AuthContext | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date()) return null;

  const membership = await prisma.membership.findUnique({
    where: {
      userId_organizationId: { userId: session.userId, organizationId: session.activeOrganizationId },
    },
    include: { organization: true },
  });
  if (!membership) return null;

  return {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    organizationId: membership.organizationId,
    organizationName: membership.organization.name,
    role: membership.role,
  };
}

export async function getAuth(): Promise<AuthContext | null> {
  const store = await cookies();
  return resolveSession(store.get(SESSION_COOKIE)?.value);
}

export async function requireAuth(): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) throw new UnauthorizedError("Not signed in");
  return auth;
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}
