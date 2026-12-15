import { SqliteDatabase } from "./sqlite.ts";

export function openRuntime() {
  const { SHENK_DATABASE, SHENK_MIGRATIONS, SHENK_INTERNAL_MIGRATIONS, SHENK_PUBLIC_ORIGIN, AI_JOB_ENCRYPTION_KEY } = process.env;
  if (!SHENK_DATABASE || !SHENK_MIGRATIONS || !SHENK_PUBLIC_ORIGIN) throw new Error("missing_server_configuration");
  if (!["SHENK_TOKEN", "ADMIN_TOKEN", "TIMER_TOKEN", "SYNC_TOKEN"].some(key => process.env[key])) throw new Error("missing_authentication_configuration");
  if (AI_JOB_ENCRYPTION_KEY && (AI_JOB_ENCRYPTION_KEY.length < 32 || !SHENK_INTERNAL_MIGRATIONS)) throw new Error("invalid_queue_configuration");
  const DB = new SqliteDatabase(SHENK_DATABASE);
  DB.migrate(SHENK_MIGRATIONS);
  if (SHENK_INTERNAL_MIGRATIONS) DB.migrate(SHENK_INTERNAL_MIGRATIONS);
  const values = Object.fromEntries(["SHENK_TOKEN", "ADMIN_TOKEN", "TIMER_TOKEN", "SYNC_TOKEN", "ALLOWED_ORIGINS", "AI_JOB_ENCRYPTION_KEY", "SHENK_DEPLOYMENT_MODE", "SHENK_MCP_PUBLIC_ORIGIN"].map(key => [key, process.env[key]]));
  return { DB, env: { ...values, DB }, origin: SHENK_PUBLIC_ORIGIN, queueEnabled: Boolean(AI_JOB_ENCRYPTION_KEY) };
}
