import type { Role } from "@prisma/client";

/**
 * Permissions are explicit strings so that route handlers and UI components
 * check the same thing. Roles are ranked: OWNER > ADMIN > AGENT > VIEWER.
 */
export const PERMISSIONS = [
  "ticket:read",
  "ticket:create",
  "ticket:update",
  "ticket:reply",
  "ticket:note",
  "dashboard:read",
  "sla:manage",
  "apikey:manage",
  "member:manage",
  "org:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const VIEWER: Permission[] = ["ticket:read", "dashboard:read"];
const AGENT: Permission[] = [...VIEWER, "ticket:create", "ticket:update", "ticket:reply", "ticket:note"];
const ADMIN: Permission[] = [...AGENT, "sla:manage", "apikey:manage", "member:manage"];
const OWNER: Permission[] = [...ADMIN, "org:manage"];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  VIEWER,
  AGENT,
  ADMIN,
  OWNER,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(permission: Permission) {
    super(`Missing permission: ${permission}`);
    this.name = "ForbiddenError";
  }
}

export function assertCan(role: Role, permission: Permission): void {
  if (!can(role, permission)) throw new ForbiddenError(permission);
}
