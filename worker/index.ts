import { prisma } from "../src/lib/db";
import { Worker } from "../src/lib/queue/worker";

const worker = new Worker();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(JSON.stringify({ msg: "worker.stopping", signal }));
    worker.stop();
  });
}

worker
  .start()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
