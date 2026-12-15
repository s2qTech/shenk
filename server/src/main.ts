// The existing Worker remains the single role/validation/CAS implementation.
// Only its Cloudflare storage and execution boundaries are adapted here.
// @ts-expect-error Existing JavaScript boundary is verified through API tests.
import worker, { ecsBoundary } from "../../cloudflare/worker.js";
import { createApi } from "./api.ts";
import { openRuntime } from "./runtime.ts";
import { ReviewQueue, queueHandler } from "./review-queue.ts";
import type { Boundary } from "./boundary.ts";

const { DB, env, origin, queueEnabled } = openRuntime();
const handler = queueEnabled ? queueHandler(worker, new ReviewQueue(DB, ecsBoundary as Boundary, env)) : worker;
const app = createApi(handler, env, origin);
app.addHook("onClose", async () => DB.close());
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void app.close(); });
await app.listen({ host: "127.0.0.1", port: Number(process.env.SHENK_PORT || "3000") });
