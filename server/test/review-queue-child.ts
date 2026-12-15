// Isolated synthetic process-kill helper, intentionally never closes SQLite.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
// @ts-expect-error ECS build exports the shared Worker boundary.
import { ecsBoundary } from "../dist/worker.js";
import { SqliteDatabase } from "../src/sqlite.ts";
import { ReviewQueue } from "../src/review-queue.ts";
import type { Boundary } from "../src/boundary.ts";

const [filename, phase] = process.argv.slice(2);
if (!filename || !process.env.SHENK_SYNTHETIC_TEST_KEY) throw new Error("missing_synthetic_test_configuration");
const DB = new SqliteDatabase(filename);
DB.migrate(fileURLToPath(new URL("../../cloudflare/migrations", import.meta.url)));
DB.migrate(fileURLToPath(new URL("../migrations", import.meta.url)));
const queue = new ReviewQueue(DB, ecsBoundary as Boundary, { AI_JOB_ENCRYPTION_KEY: process.env.SHENK_SYNTHETIC_TEST_KEY });
await queue.submit({
  jobId: "daily-review:2099:process-kill", inputDigest: `sha256:${"a".repeat(64)}`,
  provider: { id: "deepseek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-flash", apiKey: randomBytes(24).toString("hex") },
  snapshot: { schema: "daily_review_snapshot", date: "2099-01-01", records: [] }
});
if (phase !== "QUEUED") {
  const claim = queue.claim()!;
  if (phase !== "CLAIMED") queue.markExecuting(claim);
  if (phase === "RESULT_READY") await queue.stageOutcome(claim, { state: "SUCCEEDED", review: { conclusion: "合成结果" }, upstreamRequests: 1 });
}
process.kill(process.pid, "SIGKILL");
