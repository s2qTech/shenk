import { reader } from "./coach-lookup.ts";
import { fixedModel, supportsStrict } from "./coach-output.ts";
import { research } from "./coach-evidence.ts";
import { SqliteDatabase } from "./sqlite.ts";
import { failure, type Boundary, type JsonObject, type Outcome } from "./boundary.ts";
import type { Handler } from "./api.ts";
import { coachId, generateCoach, validateCoachSnapshot } from "./coach.ts";

export type Claim = { job_id: string; generation: number; payload_ciphertext: string; phase: string; lease_until: number };
export class ReviewQueue {
  readonly db: SqliteDatabase;
  readonly boundary: Boundary;
  readonly env: JsonObject;
  constructor(db: SqliteDatabase, boundary: Boundary, env: JsonObject) {
    this.db = db;
    this.boundary = boundary;
    this.env = env;
  }
  private transaction<T>(work: () => T): T {
    this.db.sql.exec("BEGIN IMMEDIATE");
    try { const value = work(); this.db.sql.exec("COMMIT"); return value; }
    catch (error) { this.db.sql.exec("ROLLBACK"); throw error; }
  }
  private existing(id: string, digest: string, retry: unknown) {
    const row = this.db.sql.prepare("SELECT * FROM ai_daily_review_jobs WHERE job_id=?").get(id);
    if (row && row.input_digest !== digest) throw failure("daily_review_job_conflict", 409);
    return row && (row.state !== "FAILED" || retry !== true) ? this.boundary.dailyReviewJobResponse(row) : null;
  }
  proposalStatus(id: string) {
    if (!coachId.test(id)) throw failure("invalid_coach_job", 400);
    const row = this.db.sql.prepare("SELECT * FROM ai_daily_review_jobs WHERE job_id=?").get(id);
    if (!row) throw failure("coach_job_missing", 404);
    return this.boundary.dailyReviewJobResponse(row);
  }
  async submit(body: JsonObject, proposal = false) {
    const id = String(body.jobId || "");
    const digest = String(body.inputDigest || "");
    if (!/^[a-zA-Z0-9:_-]{8,160}$/.test(id) || !/^sha256:[a-f0-9]{64}$/.test(digest)) throw failure("invalid_daily_review_job", 400);
    if (proposal !== coachId.test(id)) throw failure("invalid_ai_job_scope", 400);
    if (proposal) {
      if (Object.keys(body).some(key => !["snapshot", "provider", "inputDigest", "jobId", "retry"].includes(key)) ||
        ("retry" in body && typeof body.retry !== "boolean")) throw failure("invalid_coach_request", 400);
      validateCoachSnapshot(body.snapshot);
    }
    const existing = this.existing(id, digest, body.retry);
    if (existing) return existing;
    const provider=this.boundary.validateAiProvider(body) as JsonObject;
    const fixed = proposal && fixedModel((body.snapshot as JsonObject).coaching as JsonObject | undefined);
    if (fixed && (!supportsStrict(provider) || provider.model !== fixed)) throw failure("invalid_ai_provider",400);
    if (!proposal) this.boundary.validateDailyReviewSnapshot(body.snapshot);
    const sealed = await this.boundary.sealDailyReviewPayload(this.env, id, body);
    return this.transaction(() => {
      const concurrent = this.existing(id, digest, body.retry);
      if (concurrent) return concurrent;
      const now = new Date().toISOString();
      this.db.sql.prepare(`INSERT INTO ai_daily_review_jobs(job_id,input_digest,state,created_at,updated_at) VALUES (?,?,'RUNNING',?,?)
        ON CONFLICT(job_id) DO UPDATE SET state='RUNNING',review_json=NULL,usage_json=NULL,finish_reason=NULL,upstream_requests=0,error_code=NULL,updated_at=excluded.updated_at`).run(id, digest, now, now);
      this.db.sql.prepare(`INSERT INTO ecs_review_queue(job_id,phase,payload_ciphertext,created_at,updated_at) VALUES (?,'QUEUED',?,?,?)
        ON CONFLICT(job_id) DO UPDATE SET generation=generation+1,phase='QUEUED',payload_ciphertext=excluded.payload_ciphertext,outcome_ciphertext=NULL,lease_until=NULL,updated_at=excluded.updated_at`).run(id, sealed, now, now);
      return this.boundary.dailyReviewJobResponse(this.db.sql.prepare("SELECT * FROM ai_daily_review_jobs WHERE job_id=?").get(id)!);
    });
  }
  claim(now = Date.now()): Claim | null {
    return this.transaction(() => {
      const row = this.db.sql.prepare("SELECT job_id FROM ecs_review_queue WHERE phase='QUEUED' AND NOT EXISTS (SELECT 1 FROM ecs_review_queue WHERE phase IN ('CLAIMED','EXECUTING')) ORDER BY created_at,job_id LIMIT 1").get();
      if (!row) return null;
      return this.db.sql.prepare("UPDATE ecs_review_queue SET phase='CLAIMED',generation=generation+1,lease_until=?,updated_at=? WHERE job_id=? AND phase='QUEUED' RETURNING *").get(now + 15_000, new Date(now).toISOString(), row.job_id) as Claim | undefined ?? null;
    });
  }
  markExecuting(claim: Claim, now = Date.now()) {
    // Commit before the upstream request. Once this phase is reached, an
    // expired lease is uncertain execution, never an automatic provider retry.
    return Number(this.db.sql.prepare("UPDATE ecs_review_queue SET phase='EXECUTING',lease_until=?,updated_at=? WHERE job_id=? AND generation=? AND phase='CLAIMED' AND lease_until>?")
      .run(now + 360_000, new Date(now).toISOString(), claim.job_id, claim.generation, now).changes) === 1;
  }
  async stageOutcome(claim: Claim, outcome: Outcome) {
    const ciphertext = await this.boundary.sealDailyReviewPayload(this.env, claim.job_id, outcome);
    return Number(this.db.sql.prepare("UPDATE ecs_review_queue SET phase='RESULT_READY',outcome_ciphertext=?,updated_at=? WHERE job_id=? AND generation=? AND phase='EXECUTING' AND lease_until>?")
      .run(ciphertext, new Date().toISOString(), claim.job_id, claim.generation, Date.now()).changes) === 1;
  }
  async flushReady() {
    const rows = this.db.sql.prepare("SELECT job_id,generation,outcome_ciphertext FROM ecs_review_queue WHERE phase='RESULT_READY'").all();
    for (const row of rows) {
      const outcome = await this.boundary.openDailyReviewPayload(this.env, String(row.job_id), String(row.outcome_ciphertext));
      this.transaction(() => {
        const current = this.db.sql.prepare("SELECT phase,generation FROM ecs_review_queue WHERE job_id=?").get(row.job_id);
        if (!current || current.phase !== "RESULT_READY" || current.generation !== row.generation) return;
        if (outcome.state !== "SUCCEEDED" && outcome.state !== "FAILED") throw new Error("invalid_durable_outcome");
        this.db.sql.prepare("UPDATE ai_daily_review_jobs SET state=?,review_json=?,usage_json=?,finish_reason=?,upstream_requests=?,error_code=?,updated_at=? WHERE job_id=? AND state='RUNNING'")
          .run(outcome.state, outcome.state === "SUCCEEDED" ? JSON.stringify(outcome.review) : null, JSON.stringify(outcome.usage || {}), String(outcome.finishReason || "") || null,
            Number(outcome.upstreamRequests || 0), outcome.state === "FAILED" ? String(outcome.error || "ai_provider_unknown") : null, new Date().toISOString(), row.job_id);
        this.db.sql.prepare("UPDATE ecs_review_queue SET phase='DONE',payload_ciphertext=NULL,outcome_ciphertext=NULL,lease_until=NULL WHERE job_id=? AND generation=?").run(row.job_id, row.generation);
      });
    }
  }
  recover(now = Date.now()) {
    this.transaction(() => {
      this.db.sql.prepare("UPDATE ecs_review_queue SET phase='QUEUED',generation=generation+1,lease_until=NULL WHERE phase='CLAIMED' AND lease_until<=?").run(now);
      const expired = this.db.sql.prepare("SELECT job_id,generation FROM ecs_review_queue WHERE phase='EXECUTING' AND lease_until<=?").all(now);
      for (const row of expired) {
        this.db.sql.prepare("UPDATE ai_daily_review_jobs SET state='FAILED',error_code='ai_provider_execution_uncertain',upstream_requests=max(upstream_requests,1),updated_at=? WHERE job_id=? AND state='RUNNING'").run(new Date(now).toISOString(), row.job_id);
        this.db.sql.prepare("UPDATE ecs_review_queue SET phase='DONE',generation=generation+1,payload_ciphertext=NULL,outcome_ciphertext=NULL,lease_until=NULL WHERE job_id=? AND generation=?").run(row.job_id, row.generation);
      }
    });
  }
  async processOne(generate?:(body:JsonObject)=>Promise<Omit<Outcome,"state">>) {
    this.recover();
    await this.flushReady();
    const claim = this.claim();
    if (!claim) return false;
    let body: JsonObject;
    try {
      body = await this.boundary.openDailyReviewPayload(this.env, claim.job_id, claim.payload_ciphertext);
      const job = this.db.sql.prepare("SELECT input_digest FROM ai_daily_review_jobs WHERE job_id=?").get(claim.job_id)!;
      if (body.jobId !== claim.job_id || body.inputDigest !== job.input_digest) throw failure("daily_review_job_payload_mismatch", 400);
    } catch (error) {
      if (this.markExecuting(claim)) {
        await this.stageOutcome(claim, { state: "FAILED", error: this.boundary.safeAiErrorCode(error), upstreamRequests: 0 });
        await this.flushReady();
      }
      return true;
    }
    if (!this.markExecuting(claim)) return true;
    const beforeSecond=()=>{
      const change=this.db.sql.prepare(`UPDATE ai_daily_review_jobs SET upstream_requests=2
        WHERE job_id=? AND state='RUNNING' AND EXISTS (SELECT 1 FROM ecs_review_queue
        WHERE job_id=? AND generation=? AND phase='EXECUTING' AND lease_until>?)`)
        .run(claim.job_id,claim.job_id,claim.generation,Date.now());
      if(!change.changes) throw failure("ai_provider_execution_uncertain",502);
    };
    let outcome: Outcome;
    try {
      const result=generate ? await generate(body) : coachId.test(String(body.jobId))
        ? await generateCoach(body,this.boundary,research,reader(this.db.sql),beforeSecond)
        : await this.boundary.generateDailyReview(body);
      outcome={...result,state:"SUCCEEDED"};
    }
    catch (error) {
      const metadata = error && typeof error === "object" ? error as JsonObject : {};
      outcome = { state: "FAILED", error: this.boundary.safeAiErrorCode(error), usage: metadata.usage, finishReason: String(metadata.finishReason || "") || null, upstreamRequests: Number(metadata.upstreamRequests || 1) };
    }
    await this.stageOutcome(claim, outcome);
    await this.flushReady();
    return true;
  }
}

export function queueHandler(worker: Handler, queue: ReviewQueue): Handler {
  return { async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const submitCoach = request.method === "POST" && path === "/api/ai/coach-proposals";
    const pollCoach = request.method === "GET" && path.match(/^\/api\/ai\/coach-proposals\/([^/]+)$/);
    if (!submitCoach && !pollCoach && !(request.method === "POST" && path === "/api/ai/daily-review")) return worker.fetch(request, env);
    try {
      queue.boundary.assertAiReviewRole(queue.boundary.requireAuth(request, env));
      const result = pollCoach ? queue.proposalStatus(pollCoach[1]) :
        await queue.submit(await queue.boundary.readJson(request), submitCoach);
      if (submitCoach || pollCoach) {
        const { review, ...status } = result;
        return queue.boundary.json({ ...status, proposal: review }, submitCoach && status.state === "RUNNING" ? 202 : 200, request, env);
      }
      return queue.boundary.json(result, result.state === "RUNNING" ? 202 : 200, request, env);
    } catch (error) {
      const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 500;
      return queue.boundary.json({ ok: false, error: status === 500 ? "server_error" : queue.boundary.safeAiErrorCode(error) }, status, request, env);
    }
  } };
}
