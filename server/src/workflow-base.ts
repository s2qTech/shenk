// The API reuses the existing request handler. Durable execution is supplied
// by the ECS queue adapter in S2, not an in-memory Workflow replacement.
export class WorkflowEntrypoint {
  env: unknown;
  constructor(_context: unknown, env: unknown) { this.env = env; }
}
