-- Server-local execution state only. Shared AI job/API states remain unchanged.
CREATE TABLE ecs_review_queue (
  job_id TEXT PRIMARY KEY REFERENCES ai_daily_review_jobs(job_id),
  generation INTEGER NOT NULL DEFAULT 0,
  phase TEXT NOT NULL CHECK (phase IN ('QUEUED','CLAIMED','EXECUTING','RESULT_READY','DONE')),
  payload_ciphertext TEXT,
  outcome_ciphertext TEXT,
  lease_until INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_ecs_review_queue_phase ON ecs_review_queue(phase, lease_until);
