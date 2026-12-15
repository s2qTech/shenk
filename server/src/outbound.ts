import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";

export function isPublicAddress(address: string) {
  try { return ipaddr.process(address).range() === "unicast"; } catch { return false; }
}

export async function resolvePublicHost(hostname: string, resolve = lookup) {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolve(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new Error("private_ai_provider_url_forbidden");
  return addresses;
}

// DNS is resolved once, checked in full, then pinned at connection time. No
// redirect may move provider credentials to another origin or ECS metadata.
export async function providerFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new Error("invalid_ai_provider_url");
  const signal = init.signal || AbortSignal.timeout(300_000);
  signal.throwIfAborted();
  let cancel: () => void = () => {};
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
  });
  let addresses;
  try { addresses = await Promise.race([resolvePublicHost(url.hostname), cancelled]); }
  finally { signal.removeEventListener("abort", cancel); }
  signal.throwIfAborted();
  const agent = new Agent({
    connect: {
      lookup: (_hostname, options, callback) => {
        const eligible = addresses.filter(item => !options.family || item.family === options.family);
        if (!eligible.length) return callback(new Error("ai_provider_dns_family_unavailable"), "", 4);
        if (options.all) callback(null, eligible);
        else callback(null, eligible[0].address, eligible[0].family);
      }
    },
    headersTimeout: 300_000,
    bodyTimeout: 300_000
  });
  try {
    const response = await undiciFetch(url, { ...init, signal, redirect: "manual", dispatcher: agent } as Parameters<typeof undiciFetch>[1]);
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (response.body) {
      for await (const chunk of response.body) {
        length += chunk.byteLength;
        if (length > 2 * 1024 * 1024) throw new Error("ai_provider_response_invalid");
        chunks.push(chunk);
      }
    }
    return new Response(new Uint8Array(Buffer.concat(chunks)).buffer, { status: response.status, headers: Object.fromEntries(response.headers) });
  } finally { await agent.destroy(); }
}
