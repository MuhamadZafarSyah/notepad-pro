import { parseOrigins, readConfig, type Config, type Env } from "./env.ts";
import {
  BLOCK_FINISH_REASONS,
  readGeminiStream,
  startGeneration,
  type Generation,
  type GeminiChunk,
} from "./gemini.ts";
import { ipBucket, nextResetIso, type Quota, type ReserveCode } from "./limits.ts";
import { buildPrompt, OUT_OF_SCOPE, validateRequest } from "./prompts.ts";
import { fingerprint, issueToken, keyedHash, verifyToken } from "./token.ts";

export { Limiter } from "./limiter.ts";

const MAX_BODY_BYTES = 32 * 1024;
/** For `ask`, hold back this much text to detect the out-of-scope sentinel before streaming. */
const SCOPE_BUFFER_CHARS = 40;

type HeaderMap = Record<string, string>;

const BASE_HEADERS: HeaderMap = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const encoder = new TextEncoder();

function log(entry: Record<string, unknown>): void {
  // Never log selected text, questions, model output, tokens or API keys.
  console.log(JSON.stringify(entry));
}

function json(status: number, data: unknown, cors: HeaderMap): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

function fail(
  status: number,
  code: string,
  message: string,
  cors: HeaderMap,
  extra?: Record<string, unknown>
): Response {
  return json(status, { error: { code, message, ...extra } }, cors);
}

/** Returns CORS headers, `{}` when there is no Origin (non-browser client), or null when the origin is refused. */
function corsFor(origin: string | null, allowed: Set<string>): HeaderMap | null {
  if (!origin) return {};
  if (!allowed.has(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function sse(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function clientIp(request: Request): string {
  // Set by Cloudflare's edge; a value sent by the client is overwritten in production.
  // IPv6 is counted per /64, the block one subscriber usually gets.
  return ipBucket(request.headers.get("CF-Connecting-IP") ?? "unknown");
}

function bearer(request: Request): string | null {
  const auth = request.headers.get("Authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : null;
}

function limiter(env: Env, name: string) {
  return env.LIMITER.get(env.LIMITER.idFromName(name));
}

function nonce(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readBodyCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

let fingerprintCache: { raw: string; fps: string[] } | null = null;

async function keyFingerprints(keys: string[]): Promise<string[]> {
  const raw = keys.join(",");
  if (fingerprintCache?.raw !== raw) {
    fingerprintCache = { raw, fps: await Promise.all(keys.map(fingerprint)) };
  }
  return fingerprintCache.fps;
}

async function authenticate(request: Request, cfg: Config): Promise<string | null> {
  const token = bearer(request);
  return token ? verifyToken(cfg.tokenSecrets, token) : null;
}

const RESERVE_ERRORS: Record<ReserveCode, { status: number; message: string }> = {
  QUOTA_EXHAUSTED: { status: 429, message: "Daily AI quota used up." },
  RATE_LIMITED: { status: 429, message: "Too many AI requests. Wait a minute and try again." },
  REQUEST_IN_PROGRESS: { status: 409, message: "Another AI request is still running." },
  DUPLICATE_REQUEST: { status: 409, message: "This request was already processed." },
};

async function handleInstall(request: Request, env: Env, cfg: Config, cors: HeaderMap): Promise<Response> {
  const ipKey = await keyedHash(cfg.ipHashSecret, clientIp(request));
  const allowed = await limiter(env, `ip:${ipKey}`).hit("install", cfg.ipInstallLimit);
  if (!allowed) {
    log({ evt: "install_refused" });
    return fail(429, "RATE_LIMITED", "Too many new installs from this network today. Try again tomorrow.", cors);
  }
  const now = Date.now();
  const { token } = await issueToken(cfg.tokenSecrets, now);
  log({ evt: "install_created" });
  return json(
    201,
    { token, quota: { limit: cfg.dailyQuota, remaining: cfg.dailyQuota, resetAt: nextResetIso(now) } },
    cors
  );
}

async function handleQuota(request: Request, env: Env, cfg: Config, cors: HeaderMap): Promise<Response> {
  const installId = await authenticate(request, cfg);
  if (!installId) return fail(401, "INVALID_TOKEN", "Missing or invalid token.", cors);
  const quota = await limiter(env, `install:${installId}`).quota(cfg.dailyQuota);
  return json(200, { quota }, cors);
}

async function handleComplete(
  request: Request,
  env: Env,
  cfg: Config,
  cors: HeaderMap,
  ctx: ExecutionContext
): Promise<Response> {
  const started = Date.now();

  const raw = await readBodyCapped(request, MAX_BODY_BYTES);
  if (raw === null) return fail(413, "INPUT_TOO_LONG", "Request is too large.", cors);

  const installId = await authenticate(request, cfg);
  if (!installId) return fail(401, "INVALID_TOKEN", "Missing or invalid token.", cors);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "INVALID_REQUEST", "Body must be JSON.", cors);
  }
  const validation = validateRequest(body);
  if (!validation.ok) {
    return fail(validation.code === "INPUT_TOO_LONG" ? 413 : 400, validation.code, validation.message, cors);
  }
  const req = validation.value;
  const logBase = { action: req.action };

  // Per-IP attempts are counted and never refunded, to slow down token farming.
  const ipKey = await keyedHash(cfg.ipHashSecret, clientIp(request));
  if (!(await limiter(env, `ip:${ipKey}`).hit("ai", cfg.ipDailyLimit))) {
    log({ ...logBase, evt: "complete", status: "ip_limited" });
    return fail(429, "RATE_LIMITED", "Too many AI requests from this network today.", cors);
  }

  const install = limiter(env, `install:${installId}`);
  const reservation = await install.reserve(req.requestId, cfg.dailyQuota, cfg.burstLimit);
  if (reservation.code) {
    const e = RESERVE_ERRORS[reservation.code];
    log({ ...logBase, evt: "complete", status: reservation.code });
    return fail(e.status, reservation.code, e.message, cors, { quota: reservation.quota });
  }

  const global = limiter(env, "global");
  let globalHeld = false;
  let geminiAnswered = false;
  let committed = false;
  let generation: Generation | null = null;

  try {
    if (!(await global.hit("calls", cfg.globalDailyCap))) {
      log({ ...logBase, evt: "complete", status: "global_cap" });
      return fail(503, "SERVICE_BUSY", "The AI service is busy today. Try again later.", cors);
    }
    globalHeld = true;

    const fps = await keyFingerprints(cfg.keys);
    const order = await global.pickKeys(fps);
    if (order.length === 0) {
      log({ ...logBase, evt: "complete", status: "all_keys_cooling" });
      return fail(503, "SERVICE_BUSY", "The AI service is busy. Try again in a minute.", cors);
    }

    const prompt = buildPrompt(req, nonce());
    const generationConfig: Record<string, unknown> = {
      temperature: prompt.temperature,
      maxOutputTokens: prompt.maxOutputTokens,
    };
    if (cfg.thinkingBudget !== null) {
      generationConfig.thinkingConfig = { thinkingBudget: cfg.thinkingBudget };
    }

    const start = await startGeneration({
      keys: cfg.keys,
      fingerprints: fps,
      order,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      body: {
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: "user", parts: [{ text: prompt.user }] }],
        generationConfig,
      },
      cooldown: (fp, ms) => global.cooldown(fp, ms),
      log: (entry) => log({ ...logBase, ...entry }),
    });

    if (!start.ok) {
      log({ ...logBase, evt: "complete", status: start.code, ms: Date.now() - started });
      return start.code === "SERVICE_BUSY"
        ? fail(503, "SERVICE_BUSY", "The AI service is busy. Try again in a minute.", cors)
        : fail(502, "UPSTREAM_ERROR", "The AI service returned an error.", cors);
    }
    generation = start;
    geminiAnswered = true;

    // Read until there is visible text (or, for `ask`, enough to check for the sentinel).
    const gen = readGeminiStream(start.reader);
    const need = req.action === "ask" ? SCOPE_BUFFER_CHARS : 1;
    let buffered = "";
    let finishReason: string | undefined;
    let blockReason: string | undefined;
    try {
      while (buffered.trimStart().length < need) {
        const next: IteratorResult<GeminiChunk> = await gen.next();
        if (next.done) break;
        buffered += next.value.text;
        finishReason = next.value.finishReason ?? finishReason;
        blockReason = next.value.blockReason ?? blockReason;
      }
    } catch {
      start.cancel();
      log({ ...logBase, evt: "complete", status: "upstream_stream_error", key: start.keyIndex });
      return fail(502, "UPSTREAM_ERROR", "The AI service returned an error.", cors);
    }

    if (!buffered.trim()) {
      start.cancel();
      const blocked = !!blockReason || (finishReason !== undefined && BLOCK_FINISH_REASONS.has(finishReason));
      log({ ...logBase, evt: "complete", status: blocked ? "blocked" : "empty", key: start.keyIndex });
      return blocked
        ? fail(422, "BLOCKED", "The AI declined to process this text.", cors)
        : fail(502, "UPSTREAM_ERROR", "The AI service returned an empty answer.", cors);
    }

    if (req.action === "ask" && buffered.trimStart().startsWith(OUT_OF_SCOPE)) {
      start.cancel();
      log({ ...logBase, evt: "complete", status: "out_of_scope", key: start.keyIndex });
      return fail(422, "OUT_OF_SCOPE", "This question is not about the selected text.", cors);
    }

    start.firstTokenReceived();
    await install.commit(req.requestId, cfg.dailyQuota);
    committed = true;

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    ctx.waitUntil(
      pump({
        gen,
        firstText: buffered,
        firstFinishReason: finishReason,
        writer: writable.getWriter(),
        generation: start,
        finalQuota: () => install.quota(cfg.dailyQuota),
        onEnd: (status) => log({ ...logBase, evt: "complete", status, key: start.keyIndex, ms: Date.now() - started }),
      })
    );

    return new Response(readable, {
      status: 200,
      headers: { ...BASE_HEADERS, ...cors, "Content-Type": "text/event-stream; charset=utf-8" },
    });
  } catch (err) {
    generation?.cancel();
    throw err;
  } finally {
    if (!committed) {
      await install.release(req.requestId).catch(() => {});
      // The global cap protects the Gemini quota, so only refund it when Gemini never answered.
      if (globalHeld && !geminiAnswered) await global.unhit("calls").catch(() => {});
    }
  }
}

async function pump(opts: {
  gen: AsyncGenerator<GeminiChunk>;
  firstText: string;
  firstFinishReason?: string;
  writer: WritableStreamDefaultWriter<Uint8Array>;
  generation: Generation;
  finalQuota: () => Promise<Quota>;
  onEnd: (status: string) => void;
}): Promise<void> {
  let clientGone = false;
  const write = async (chunk: Uint8Array) => {
    if (clientGone) return;
    try {
      await opts.writer.write(chunk);
    } catch {
      clientGone = true;
    }
  };

  let status = "ok";
  let finishReason = opts.firstFinishReason;
  try {
    await write(sse("delta", { text: opts.firstText }));
    while (!clientGone) {
      const next = await opts.gen.next();
      if (next.done) break;
      finishReason = next.value.finishReason ?? finishReason;
      if (next.value.text) await write(sse("delta", { text: next.value.text }));
    }
    if (clientGone) {
      status = "client_aborted";
      opts.generation.cancel();
    } else {
      // Anything but a normal STOP means the answer may be incomplete (length limit, safety cut-off).
      const truncated = finishReason !== undefined && finishReason !== "STOP";
      if (truncated) status = `truncated_${finishReason}`;
      await write(sse("done", { quota: await opts.finalQuota(), truncated }));
    }
  } catch {
    status = "stream_interrupted";
    opts.generation.cancel();
    await write(sse("error", { code: "UPSTREAM_ERROR", message: "The AI response was interrupted." }));
  } finally {
    opts.generation.finish();
    await opts.writer.close().catch(() => {});
    opts.onEnd(status);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    const cors = corsFor(request.headers.get("Origin"), parseOrigins(env.ALLOWED_ORIGINS));
    if (!cors) return fail(403, "FORBIDDEN_ORIGIN", "Origin not allowed.", {});

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...cors } });
    }
    if (request.method === "GET" && (path === "/" || path === "/health")) {
      return json(200, { ok: true, service: "notepad-pro-ai" }, cors);
    }

    const loaded = readConfig(env);
    if ("missing" in loaded) {
      log({ evt: "config_missing", missing: loaded.missing });
      return fail(503, "SERVICE_UNAVAILABLE", "AI service is not configured.", cors);
    }
    const cfg = loaded.config;

    try {
      if (request.method === "POST" && path === "/v1/install") return await handleInstall(request, env, cfg, cors);
      if (request.method === "GET" && path === "/v1/quota") return await handleQuota(request, env, cfg, cors);
      if (request.method === "POST" && path === "/v1/ai/complete") {
        return await handleComplete(request, env, cfg, cors, ctx);
      }
      return fail(404, "NOT_FOUND", "Not found.", cors);
    } catch (err) {
      log({ evt: "internal_error", path, error: err instanceof Error ? err.name : "unknown" });
      return fail(500, "INTERNAL", "Something went wrong.", cors);
    }
  },
} satisfies ExportedHandler<Env>;
