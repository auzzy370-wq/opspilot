import { prisma } from "../src/lib/db";
import { Worker } from "../src/lib/queue/worker";
new Worker().drain().then((n) => console.log("processed", n)).finally(() => prisma.$disconnect());
