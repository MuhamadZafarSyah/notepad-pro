// Client for the Notepad Pro AI proxy (ai-worker/). The app never talks to Gemini directly
// and never holds an API key: it only has an anonymous install token for its daily quota.

export type AiAction =
  | "improve"
  | "fix_spelling"
  | "summarize"
  | "simplify"
  | "shorter"
  | "longer"
  | "tone"
  | "translate"
  | "explain"
  | "explain_code"
  | "comment_code"
  | "ask";

export type AiTone = "formal" | "casual" | "professional" | "friendly";

export interface AiQuota {
  limit: number;
  remaining: number;
  resetAt: string;
}

export interface AiRequest {
  action: AiAction;
  text: string;
  targetLang?: string;
  tone?: AiTone;
  instruction?: string;
}

export type AiErrorCode =
  | "NOT_CONFIGURED"
  | "NETWORK"
  | "ABORTED"
  | "INVALID_REQUEST"
  | "INPUT_TOO_LONG"
  | "INVALID_TOKEN"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "REQUEST_IN_PROGRESS"
  | "DUPLICATE_REQUEST"
  | "OUT_OF_SCOPE"
  | "BLOCKED"
  | "FORBIDDEN_ORIGIN"
  | "SERVICE_BUSY"
  | "SERVICE_UNAVAILABLE"
  | "UPSTREAM_ERROR"
  | "UNKNOWN";

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly quota?: AiQuota;

  constructor(code: AiErrorCode, message: string, quota?: AiQuota) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.quota = quota;
  }
}

export const AI_MAX_TEXT_CHARS = 8_000;
export const AI_MAX_INSTRUCTION_CHARS = 300;

const TOKEN_KEY = "npro.ai.token";
const ENABLED_KEY = "npro.ai.enabled";
const NOTICE_KEY = "npro.ai.noticeSeen";
const QUOTA_KEY = "npro.ai.quota";
const KNOWN_CODES = new Set<string>([
  "INVALID_REQUEST",
  "INPUT_TOO_LONG",
  "INVALID_TOKEN",
  "RATE_LIMITED",
  "QUOTA_EXHAUSTED",
  "REQUEST_IN_PROGRESS",
  "DUPLICATE_REQUEST",
  "OUT_OF_SCOPE",
  "BLOCKED",
  "FORBIDDEN_ORIGIN",
  "SERVICE_BUSY",
  "SERVICE_UNAVAILABLE",
  "UPSTREAM_ERROR",
]);

function apiBase(): string | null {
  const raw = (import.meta.env.VITE_AI_API_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function isAiConfigured(): boolean {
  return apiBase() !== null;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the token is simply re-issued next time.
  }
}

/** On by default after install; "0" means the user turned it off in Settings. */
export function loadAiEnabled(): boolean {
  return readStorage(ENABLED_KEY) !== "0";
}

export function saveAiEnabled(enabled: boolean): void {
  writeStorage(ENABLED_KEY, enabled ? "1" : "0");
}

/** The one-time privacy notice was accepted (older builds recorded this as ENABLED_KEY = "1"). */
export function loadAiNoticeSeen(): boolean {
  return readStorage(NOTICE_KEY) === "1" || readStorage(ENABLED_KEY) === "1";
}

export function saveAiNoticeSeen(): void {
  writeStorage(NOTICE_KEY, "1");
}

/**
 * Last quota the server reported, so Settings and the panel can show it offline. Display only:
 * the server keeps the real count, otherwise editing local storage would give unlimited requests.
 */
export function loadCachedQuota(now = Date.now()): AiQuota | null {
  try {
    const raw = readStorage(QUOTA_KEY);
    if (!raw) return null;
    const q = JSON.parse(raw) as AiQuota;
    if (typeof q.limit !== "number" || typeof q.remaining !== "number") return null;
    let reset = Date.parse(q.resetAt);
    if (!Number.isFinite(reset)) return null;
    if (reset > now) return q;
    // A new day started since: the server has reset the count to the full limit.
    while (reset <= now) reset += 24 * 60 * 60 * 1000;
    return { limit: q.limit, remaining: q.limit, resetAt: new Date(reset).toISOString() };
  } catch {
    return null;
  }
}

export function saveCachedQuota(quota: AiQuota | null): void {
  writeStorage(QUOTA_KEY, quota ? JSON.stringify(quota) : null);
}

/** Forgets this installation's anonymous identity. A new one is issued on the next request. */
export function clearAiToken(): void {
  writeStorage(TOKEN_KEY, null);
}

function isQuota(value: unknown): value is AiQuota {
  const q = value as AiQuota | null;
  return (
    !!q &&
    typeof q.limit === "number" &&
    typeof q.remaining === "number" &&
    typeof q.resetAt === "string"
  );
}

async function errorFromResponse(res: Response): Promise<AiError> {
  let code: AiErrorCode = "UNKNOWN";
  let message = `AI request failed (${res.status}).`;
  let quota: AiQuota | undefined;
  try {
    const data = (await res.json()) as {
      error?: { code?: unknown; message?: unknown; quota?: unknown };
    };
    const err = data.error;
    if (err && typeof err.code === "string" && KNOWN_CODES.has(err.code)) {
      code = err.code as AiErrorCode;
    }
    if (err && typeof err.message === "string") message = err.message;
    if (err && isQuota(err.quota)) quota = err.quota;
  } catch {
    // Not JSON: keep the generic message.
  }
  return new AiError(code, message, quota);
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const base = apiBase();
  if (!base) throw new AiError("NOT_CONFIGURED", "AI is not configured in this build.");
  try {
    return await fetch(`${base}${path}`, { ...init, cache: "no-store", credentials: "omit" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new AiError("ABORTED", "Request cancelled.");
    }
    throw new AiError("NETWORK", "Could not reach the AI service.");
  }
}

let installPromise: Promise<string> | null = null;

async function ensureToken(): Promise<string> {
  const existing = readStorage(TOKEN_KEY);
  if (existing) return existing;
  // Share one registration between concurrent callers.
  installPromise ??= (async () => {
    try {
      const res = await send("/v1/install", { method: "POST" });
      if (!res.ok) throw await errorFromResponse(res);
      const data = (await res.json()) as { token?: unknown };
      if (typeof data.token !== "string" || !data.token.startsWith("v1.")) {
        throw new AiError("UNKNOWN", "The AI service returned an invalid token.");
      }
      writeStorage(TOKEN_KEY, data.token);
      return data.token;
    } finally {
      installPromise = null;
    }
  })();
  return installPromise;
}

/** Runs `call` with a token, re-registering once if the stored token was rejected. */
async function withToken(call: (token: string) => Promise<Response>): Promise<Response> {
  let res = await call(await ensureToken());
  if (res.status === 401) {
    clearAiToken();
    res = await call(await ensureToken());
  }
  return res;
}

export async function fetchAiQuota(): Promise<AiQuota> {
  const res = await withToken((token) =>
    send("/v1/quota", { method: "GET", headers: { Authorization: `Bearer ${token}` } })
  );
  if (!res.ok) throw await errorFromResponse(res);
  const data = (await res.json()) as { quota?: unknown };
  if (!isQuota(data.quota)) throw new AiError("UNKNOWN", "The AI service returned an invalid quota.");
  return data.quota;
}

function newRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface AiCompletion {
  quota: AiQuota | null;
  /** The model stopped early (length limit or safety cut-off): the answer may be incomplete. */
  truncated: boolean;
}

/**
 * Streams one AI completion. `onDelta` receives text chunks as they arrive.
 * Resolves with the updated quota; rejects with an AiError.
 */
export async function streamAiCompletion(
  req: AiRequest,
  opts: { signal?: AbortSignal; onDelta: (text: string) => void }
): Promise<AiCompletion> {
  if (req.text.length > AI_MAX_TEXT_CHARS) {
    throw new AiError(
      "INPUT_TOO_LONG",
      `Selection is longer than ${AI_MAX_TEXT_CHARS.toLocaleString()} characters.`
    );
  }
  const body = JSON.stringify({ ...req, requestId: newRequestId() });
  const res = await withToken((token) =>
    send("/v1/ai/complete", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body,
      signal: opts.signal,
    })
  );
  if (!res.ok) throw await errorFromResponse(res);
  if (!res.body) throw new AiError("UPSTREAM_ERROR", "The AI service returned an empty answer.");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let quota: AiQuota | null = null;
  let finished = false;
  let truncated = false;

  const handleEvent = (block: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      return;
    }
    if (event === "delta" && typeof data.text === "string") {
      opts.onDelta(data.text);
    } else if (event === "done") {
      finished = true;
      truncated = data.truncated === true;
      if (isQuota(data.quota)) quota = data.quota;
    } else if (event === "error") {
      const code = typeof data.code === "string" && KNOWN_CODES.has(data.code) ? data.code : "UPSTREAM_ERROR";
      throw new AiError(
        code as AiErrorCode,
        typeof data.message === "string" ? data.message : "The AI response was interrupted."
      );
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      if (done) buffer += decoder.decode();
      buffer = buffer.replace(/\r\n/g, "\n");
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        handleEvent(block);
      }
      if (done) break;
    }
    if (buffer.trim()) handleEvent(buffer);
  } catch (err) {
    reader.cancel().catch(() => {});
    if (err instanceof AiError) throw err;
    if (opts.signal?.aborted) throw new AiError("ABORTED", "Request cancelled.");
    throw new AiError("NETWORK", "The connection to the AI service was lost.");
  }

  if (!finished) {
    if (opts.signal?.aborted) throw new AiError("ABORTED", "Request cancelled.");
    throw new AiError("NETWORK", "The AI response ended early.");
  }
  return { quota, truncated };
}

/** "5h 12m", "12m" or "less than a minute" until `resetAt`. */
export function formatResetIn(resetAt: string, now = Date.now()): string {
  const ms = new Date(resetAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 60_000) return "less than a minute";
  const totalMin = Math.ceil(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** User-facing text for an error. Never shows server internals. */
export function describeAiError(err: unknown): string {
  if (!(err instanceof AiError)) return "Something went wrong with the AI request.";
  switch (err.code) {
    case "NOT_CONFIGURED":
      return "AI is not available in this build.";
    case "NETWORK":
      return "AI is unavailable. Check your internet connection and try again.";
    case "ABORTED":
      return "Request cancelled.";
    case "INPUT_TOO_LONG":
      return `The selection is too long. Select at most ${AI_MAX_TEXT_CHARS.toLocaleString()} characters.`;
    case "QUOTA_EXHAUSTED":
      return err.quota
        ? `You've used all ${err.quota.limit} AI requests for today. Resets in ${formatResetIn(err.quota.resetAt)}.`
        : "You've used all AI requests for today.";
    case "RATE_LIMITED":
      return "Too many AI requests. Wait a minute and try again.";
    case "REQUEST_IN_PROGRESS":
      return "Another AI request is still running. Try again in a moment.";
    case "OUT_OF_SCOPE":
      return "That question isn't about the selected text. Ask something about the selection.";
    case "BLOCKED":
      return "The AI declined to process this text.";
    case "FORBIDDEN_ORIGIN":
      return "This version of the app can't use the AI service.";
    case "SERVICE_BUSY":
    case "SERVICE_UNAVAILABLE":
    case "UPSTREAM_ERROR":
      return "The AI service is busy right now. Try again in a minute.";
    default:
      return "Something went wrong with the AI request.";
  }
}
