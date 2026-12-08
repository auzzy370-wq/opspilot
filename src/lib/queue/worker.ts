import { prisma } from "../db";
import { claimNextJob, completeJob, ensureSlaScanScheduled, failJob } from "./queue";
import { defaultHandlers, SLA_SCAN_INTERVAL_MS, type JobHandler } from "./handlers";

export interface WorkerOptions {
  workerId?: string;
  pollIntervalMs?: number;
  handlers?: Record<string, JobHandler>;
  log?: (msg: string, meta?: Record<string, unknown>) => void;
}

export class Worker {
  private running = false;
  private readonly workerId: string;
  private readonly pollIntervalMs: number;
  private readonly handlers: Record<string, JobHandler>;
  private readonly log: NonNullable<WorkerOptions["log"]>;

  constructor(options: WorkerOptions = {}) {
    this.workerId = options.workerId ?? `worker-${process.pid}`;
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.handlers = options.handlers ?? defaultHandlers();
    this.log = options.log ?? ((msg, meta) => console.log(JSON.stringify({ msg, ...meta })));
  }

  /** Process at most one job. Returns true if a job was handled. */
  async tick(): Promise<boolean> {
    const job = await claimNextJob(prisma, this.workerId);
    if (!job) return false;
    const handler = this.handlers[job.type];
    try {
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      await handler(job);
      await completeJob(prisma, job.id);
      this.log("job.completed", { jobId: job.id, type: job.type });
    } catch (err) {
      await failJob(prisma, job, err);
      this.log("job.failed", { jobId: job.id, type: job.type, error: String(err), attempts: job.attempts });
    }
    return true;
  }

  /** Drain all currently runnable jobs (useful in tests and scripts). */
  async drain(max = 1000): Promise<number> {
    let n = 0;
    while (n < max && (await this.tick())) n++;
    return n;
  }

  async start(): Promise<void> {
    this.running = true;
    await ensureSlaScanScheduled(prisma, SLA_SCAN_INTERVAL_MS);
    this.log("worker.started", { workerId: this.workerId });
    while (this.running) {
      const worked = await this.tick();
      if (!worked) await sleep(this.pollIntervalMs);
    }
  }

  stop(): void {
    this.running = false;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
