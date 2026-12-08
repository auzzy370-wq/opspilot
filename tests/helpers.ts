import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";

export async function resetDb() {
  await prisma.job.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
}

let counter = 0;

export async function makeOrgWithUser(role: "OWNER" | "ADMIN" | "AGENT" | "VIEWER" = "OWNER") {
  counter++;
  const org = await prisma.organization.create({ data: { name: `Org ${counter}`, slug: `org-${counter}-${Date.now()}` } });
  const user = await prisma.user.create({
    data: { name: `User ${counter}`, email: `user${counter}-${Date.now()}@test.local`, passwordHash: await hashPassword("password123") },
  });
  await prisma.membership.create({ data: { userId: user.id, organizationId: org.id, role } });
  return { org, user };
}
