/**
 * Export a read-only snapshot of the demo workspace for the static GitHub
 * Pages demo. Run after `npm run db:seed`.
 */
import { writeFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { getKpis } from "../src/lib/kpi/metrics";

async function main() {
  const org = await prisma.organization.findUniqueOrThrow({ where: { slug: "acme-support" } });
  const kpis = await getKpis(org.id, 14);
  const tickets = await prisma.ticket.findMany({
    where: { organizationId: org.id },
    orderBy: { createdAt: "desc" },
    include: {
      assignee: { select: { name: true } },
      messages: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
    },
  });
  const snapshot = {
    exportedAt: new Date().toISOString(),
    organization: org.name,
    kpis,
    tickets: tickets.map((t) => ({
      id: t.id,
      number: t.number,
      subject: t.subject,
      customerName: t.customerName,
      customerEmail: t.customerEmail,
      status: t.status,
      priority: t.priority,
      category: t.category,
      source: t.source,
      assignee: t.assignee?.name ?? null,
      createdAt: t.createdAt,
      firstResponseDueAt: t.firstResponseDueAt,
      resolutionDueAt: t.resolutionDueAt,
      firstRespondedAt: t.firstRespondedAt,
      resolvedAt: t.resolvedAt,
      firstResponseSla: t.firstResponseSla,
      resolutionSla: t.resolutionSla,
      aiSummary: t.aiSummary,
      aiSuggestedReply: t.aiSuggestedReply,
      aiConfidence: t.aiConfidence,
      aiProvider: t.aiProvider,
      messages: t.messages.map((m) => ({ kind: m.kind, body: m.body, author: m.author?.name ?? null, fromEmail: m.fromEmail, createdAt: m.createdAt })),
    })),
  };
  writeFileSync("demo/data.json", JSON.stringify(snapshot, null, 1));
  console.log(`Exported ${tickets.length} tickets`);
}

main().finally(() => prisma.$disconnect());
