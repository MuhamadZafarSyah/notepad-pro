// Gemini streaming client with API key failover.

const FIRST_TOKEN_TIMEOUT_MS = 20_000;
const STREAM_TIMEOUT_MS = 90_000;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const KEY_REJECTED_COOLDOWN_MS = 60 * 60_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const NETWORK_COOLDOWN_MS = 15_000;

export interface Generation {
  ok: true;
  keyIndex: number;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  /** Switches from the first-token timeout to the overall stream timeout. */
  firstTokenReceived(): void;
  cancel(): void;
  finish(): void;
}

export type StartResult = Generation | { ok: false; code: "SERVICE_BUSY" | "UPSTREAM_ERROR" };

export type LogFn = (entry: Record<string, unknown>) => void;

interface ErrorInfo {
  status?: string;
  reason?: string;
  retryMs?: number;
}

/** Reads Google's error body only to pick a cooldown. The body is never logged or returned to clients. */
async function readErrorInfo(res: Response): Promise<ErrorInfo> {
  try {
    const raw = (await res.text()).slice(0, 8_192);
    const data = JSON.parse(raw) as unknown;
    const container = Array.isArray(data) ? data[0] : data;
    const err = (container as { error?: { status?: unknown; details?: unknown } } | null)?.error;
    if (!err) return {};
    const info: ErrorInfo = {};
    if (typeof err.status === "string" && /^[A-Z_]{1,40}$/.test(err.status)) info.status = err.status;
    if (Array.isArray(err.details)) {
      for (const d of err.details as Array<Record<string, unknown>>) {
        const type = typeof d["@type"] === "string" ? d["@type"] : "";
        if (type.endsWith("google.rpc.RetryInfo") && typeof d.retryDelay === "string") {
          const seconds = Number.parseFloat(d.retryDelay);
          if (Number.isFinite(seconds) && seconds > 0) info.retryMs = Math.min(seconds * 1_000, 24 * 3_600_000);
        }
        if (type.endsWith("google.rpc.ErrorInfo") && typeof d.reason === "string" && /^[A-Z_]{1,40}$/.test(d.reason)) {
          info.reason = d.reason;
        }
      }
    }
    return info;
  } catch {
    return {};
  }
}

export async function startGeneration(opts: {
  keys: string[];
  fingerprints: string[];
  order: number[];
  baseUrl: string;
  model: string;
  body: unknown;
  cooldown: (fingerprint: string, ms: number) => Promise<void>;
  log: LogFn;
}): Promise<StartResult> {
  // The key travels in a header, never in the URL, so it cannot end up in URL logs.
  const url = `${opts.baseUrl}/v1beta/models/${encodeURIComponent(opts.model)}:streamGenerateContent?alt=sse`;
  const payload = JSON.stringify(opts.body);

  for (const idx of opts.order) {
    const fp = opts.fingerprints[idx];
    const controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), FIRST_TOKEN_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": opts.keys[idx] },
        body: payload,
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      opts.log({ evt: "gemini_network_error", key: idx });
      await opts.cooldown(fp, NETWORK_COOLDOWN_MS);
      continue;
    }

    if (res.ok && res.body) {
      const reader = res.body.getReader();
      return {
        ok: true,
        keyIndex: idx,
        reader,
        firstTokenReceived() {
          clearTimeout(timer);
          timer = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);
        },
        cancel() {
          clearTimeout(timer);
          controller.abort();
          reader.cancel().catch(() => {});
        },
        finish() {
          clearTimeout(timer);
        },
      };
    }

    clearTimeout(timer);
    const info = await readErrorInfo(res);
    opts.log({ evt: "gemini_error", key: idx, status: res.status, reason: info.reason ?? info.status });

    const keyProblem = res.status === 401 || res.status === 403 || (info.reason ?? "").startsWith("API_KEY_");
    if (keyProblem) {
      await opts.cooldown(fp, KEY_REJECTED_COOLDOWN_MS);
      continue;
    }
    if (RETRYABLE.has(res.status)) {
      await opts.cooldown(fp, info.retryMs ?? DEFAULT_COOLDOWN_MS);
      continue;
    }
    // 400 (bad request) or 404 (wrong model): another key would fail the same way.
    return { ok: false, code: "UPSTREAM_ERROR" };
  }

  return { ok: false, code: "SERVICE_BUSY" };
}

export interface GeminiChunk {
  text: string;
  finishReason?: string;
  blockReason?: string;
}

function parseEvent(event: string): GeminiChunk | null {
  const data = event
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;

  let json: Record<string, unknown>;
  try {
    json = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (json.error) throw new Error("Gemini stream returned an error");

  const candidate = (json.candidates as Array<Record<string, unknown>> | undefined)?.[0];
  const content = candidate?.content as { parts?: Array<{ text?: unknown; thought?: unknown }> } | undefined;
  const text = (content?.parts ?? [])
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text as string)
    .join("");
  const feedback = json.promptFeedback as { blockReason?: unknown } | undefined;

  return {
    text,
    finishReason: typeof candidate?.finishReason === "string" ? candidate.finishReason : undefined,
    blockReason: typeof feedback?.blockReason === "string" ? feedback.blockReason : undefined,
  };
}

export async function* readGeminiStream(
  reader: ReadableStreamDefaultReader<Uint8Array>
): AsyncGenerator<GeminiChunk> {
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    if (done) buffer += decoder.decode();
    buffer = buffer.replace(/\r\n/g, "\n");

    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const event = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const chunk = parseEvent(event);
      if (chunk) yield chunk;
    }

    if (done) {
      if (buffer.trim()) {
        const chunk = parseEvent(buffer);
        if (chunk) yield chunk;
      }
      return;
    }
  }
}

export const BLOCK_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "RECITATION",
  "IMAGE_SAFETY",
]);
