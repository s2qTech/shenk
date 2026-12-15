// @ts-expect-error The ECS build exposes the existing Worker functions.
import { ecsBoundary } from "../../cloudflare/worker.js";
import { setTimeout } from "node:timers/promises";
import { openRuntime } from "./runtime.ts";
import { ReviewQueue } from "./review-queue.ts";
import type { Boundary } from "./boundary.ts";

const { DB, env, queueEnabled } = openRuntime();
if (!queueEnabled) throw new Error("missing_queue_configuration");
const queue = new ReviewQueue(DB, ecsBoundary as Boundary, env);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { stopping = true; });
try {
  while (!stopping) {
    try {
      if (await queue.processOne()) continue;
    } catch {
      // Do not log provider errors, keys, snapshots, results or SQL values.
      console.error("review_queue_iteration_failed");
    }
    await setTimeout(1000);
  }
} finally { DB.close(); }
