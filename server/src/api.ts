import Fastify from "fastify";

export type Handler = { fetch(request: Request, env: Record<string, unknown>): Promise<Response> };

export function createApi(handler: Handler, env: Record<string, unknown>, publicOrigin: string) {
  const origin = new URL(publicOrigin);
  const mcpOrigin = new URL(String(env.SHENK_MCP_PUBLIC_ORIGIN || publicOrigin));
  if ([origin, mcpOrigin].some(value => value.protocol !== "https:" || value.pathname !== "/" || value.search || value.hash || value.username || value.password)) {
    throw new Error("invalid_public_origin");
  }
  const app = Fastify({ logger: false, bodyLimit: 28 * 1024 * 1024, requestTimeout: 30_000, connectionTimeout: 15_000 });
  // Preserve the raw JSON boundary: Fastify must not coerce values, supply
  // defaults, strip extensions, or emit submitted bodies in validation errors.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));
  app.setErrorHandler((error, _request, reply) => {
    const code = error && typeof error === "object" && "statusCode" in error ? error.statusCode : 500;
    const status = code === 413 ? 413 : code === 415 ? 415 : 500;
    reply.code(status).send({ ok: false, error: status === 413 ? "request_too_large" : "server_error" });
  });
  app.all("/*", async (request, reply) => {
    if (request.headers["x-shenk-backend-required"] === "production" && env.SHENK_DEPLOYMENT_MODE !== "production") {
      return reply.code(503).header("Retry-After", "60").send({ ok: false, error: "backend_not_ready" });
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    // Never trust Host / forwarded headers for OAuth issuer or public URLs.
    const rawUrl = request.raw.url || "/";
    const queryIndex = rawUrl.indexOf("?");
    const pathname = queryIndex < 0 ? rawUrl : rawUrl.slice(0, queryIndex);
    // Preserve the registered MCP resource/issuer when the old Worker forwards
    // to ECS. Transport migration must not invalidate existing OAuth tokens.
    // Both origins come from protected configuration, never forwarded headers.
    const isMcp = pathname === "/mcp" || pathname.startsWith("/oauth/") || pathname.startsWith("/.well-known/oauth-");
    const url = new URL(isMcp ? mcpOrigin : origin);
    url.pathname = pathname;
    url.search = queryIndex < 0 ? "" : rawUrl.slice(queryIndex);
    const body = request.body as Buffer | undefined;
    const response = await handler.fetch(new Request(url, {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) || !body ? undefined : new Uint8Array(body).buffer
    }), env);
    if (response.status === 500) {
      response.headers.forEach((value, key) => {
        if (key.startsWith("access-control-") || key === "vary") reply.header(key, value);
      });
      return reply.code(500).send({ ok: false, error: "server_error" });
    }
    reply.code(response.status);
    response.headers.forEach((value, key) => reply.header(key, value));
    return reply.send(Buffer.from(await response.arrayBuffer()));
  });
  return app;
}
