export type JsonObject = Record<string, unknown>;
export type Outcome = {
  state: "SUCCEEDED" | "FAILED";
  review?: unknown;
  usage?: unknown;
  finishReason?: string | null;
  upstreamRequests?: number;
  error?: string;
};
export interface Boundary {
  coachVoice?: (input: JsonObject) => string;
  coachPolicy: string;
  callCompatibleAi(provider: unknown, messages: { role: string; content: string }[], maxTokens: number, options: JsonObject):
    Promise<{ content: string; finishReason: string | null; usage: unknown }>;
  requireAuth(request: Request, env: JsonObject): unknown;
  assertAiReviewRole(client: unknown): void;
  readJson(request: Request): Promise<JsonObject>;
  json(body: unknown, status: number, request: Request, env: JsonObject): Response;
  validateAiProvider(body: JsonObject): unknown;
  validateDailyReviewSnapshot(snapshot: unknown): unknown;
  sealDailyReviewPayload(env: JsonObject, id: string, body: unknown): Promise<string>;
  openDailyReviewPayload(env: JsonObject, id: string, ciphertext: string): Promise<JsonObject>;
  generateDailyReview(body: JsonObject): Promise<Omit<Outcome, "state">>;
  dailyReviewJobResponse(row: JsonObject): JsonObject;
  safeAiErrorCode(error: unknown): string;
}
export function failure(code: string, status: number): Error & { status: number } {
  return Object.assign(new Error(code), { status });
}
