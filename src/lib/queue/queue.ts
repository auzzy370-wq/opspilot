import { Prisma, type Job, type PrismaClient } from "@prisma/client";

/**
 * A small Postgres-backed job queue.
 *
 * Why not Redis/BullMQ? Keeping the queue in Postgres means one fewer service
 * to run, and enqueueing a job can share a transaction with the data change
 * that caused it (e.g. creating a ticket and scheduling its triage).
 *
 * Concurrency safety comes from `FOR UPDATE SKIP LOCKED`: several workers can
 * poll at once and each locks a different row.
 *
 * Timestamps are `timestamp without time zone` holding UTC (Prisma's default),
 * so comparisons use `NOW() AT TIME ZONE 'UTC'` instead of `NOW()`, which
 * would be in the database server's local time zone.
 */

export const JOB_TYPES = {
  TRIAGE_TICKET: "triage_ticket",
  SLA_SCAN: "sla_scan",
} as const;

export type JobType = (typeof JOB_TYPES)[keyof typeof JOB_TYPES];

type Db = PrismaClient | Prisma.TransactionClient;

export interface EnqueueOptions {
  organizationId?: string | null;
  runAt?: Date;
  maxAttempts?: number;
}

export async function enqueue(
  db: Db,
  type: JobType,
  payload: Prisma.InputJsonValue,
  options: EnqueueOptions = {},
): Promise<Job> {
  return db.job.create({
    data: {
      type,
      payload,
      organizationId: options.organizationId ?? null,
      runAt: options.runAt ?? new Date(),
      maxAttempts: options.maxAttempts ?? 3,
    },
  });
}

/**
 * Atomically claim the next runnable job. Jobs stuck in RUNNING for longer
 * than `staleLockMs` (e.g. a worker crashed) are reclaimed.
 */
export async function claimNextJob(
  prisma: PrismaClient,
  workerId: string,
  staleLockMs = 5 * 60_000,
): Promise<Job | null> {
  const staleBefore = new Date(Date.now() - staleLockMs);
  const rows = await prisma.$queryRaw<Job[]>`
    UPDATE "Job"
    SET status = 'RUNNING',
        "lockedAt" = (NOW() AT TIME ZONE 'UTC'),
        "lockedBy" = ${workerId},
        attempts = attempts + 1
    WHERE id = (
      SELECT id FROM "Job"
      WHERE (status = 'PENDING' AND "runAt" <= (NOW() AT TIME ZONE 'UTC'))
         OR (status = 'RUNNING' AND "lockedAt" < ${staleBefore})
      ORDER BY "runAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
  return rows[0] ?? null;
}

export async function completeJob(prisma: PrismaClient, jobId: string): Promise<void> {
  await prisma.job.update({
    where: { id: jobId },
    data: { status: "COMPLETED", completedAt: new Date(), lockedAt: null, lockedBy: null },
  });
}

/** Retry with exponential backoff (30s, 60s, 120s...) until maxAttempts. */
export async function failJob(prisma: PrismaClient, job: Job, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const exhausted = job.attempts >= job.maxAttempts;
  const backoffMs = 30_000 * 2 ** Math.max(0, job.attempts - 1);
  await prisma.job.update({
    where: { id: job.id },
    data: {
      status: exhausted ? "FAILED" : "PENDING",
      lastError: message.slice(0, 2000),
      runAt: exhausted ? job.runAt : new Date(Date.now() + backoffMs),
      lockedAt: null,
      lockedBy: null,
    },
  });
}

/** Make sure exactly one SLA scan is scheduled; reschedules itself after running. */
export async function ensureSlaScanScheduled(prisma: PrismaClient, intervalMs: number): Promise<void> {
  const existing = await prisma.job.findFirst({
    where: { type: JOB_TYPES.SLA_SCAN, status: { in: ["PENDING", "RUNNING"] } },
  });
  if (!existing) {
    await enqueue(prisma, JOB_TYPES.SLA_SCAN, {}, { runAt: new Date(Date.now() + intervalMs) });
  }
}
