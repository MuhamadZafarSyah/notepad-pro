import type { Limiter } from "./limiter.ts";
import { parseTokenSecrets, type TokenSecret } from "./token.ts";

export interface Env {
  LIMITER: DurableObjectNamespace<Limiter>;
  GEMINI_API_KEYS?: string;
  INSTALL_TOKEN_SECRET?: string;
  IP_HASH_SECRET?: string;
  GEMINI_MODEL?: string;
  GEMINI_BASE_URL?: string;
  GEMINI_THINKING_BUDGET?: string;
  AI_DAILY_QUOTA?: string;
  AI_BURST_LIMIT?: string;
  AI_IP_DAILY_LIMIT?: string;
  AI_IP_INSTALL_LIMIT?: string;
  AI_GLOBAL_DAILY_CAP?: string;
  ALLOWED_ORIGINS?: string;
}

export interface Config {
  keys: string[];
  tokenSecrets: TokenSecret[];
  ipHashSecret: string;
  model: string;
  baseUrl: string;
  thinkingBudget: number | null;
  dailyQuota: number;
  burstLimit: number;
  ipDailyLimit: number;
  ipInstallLimit: number;
  globalDailyCap: number;
}

const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_MODEL = "gemini-3.1-flash-lite";

function intVar(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!raw || !Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Only Google's endpoint, or a local mock for tests, may receive the API keys.
 * Anything else falls back to Google so a bad variable cannot leak keys elsewhere.
 */
export function resolveBaseUrl(raw: string | undefined): string {
  if (!raw) return GOOGLE_BASE_URL;
  try {
    const url = new URL(raw);
    const isGoogle = url.protocol === "https:" && url.hostname === "generativelanguage.googleapis.com";
    const isLocal =
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "127.0.0.1" || url.hostname === "localhost");
    return isGoogle || isLocal ? url.origin : GOOGLE_BASE_URL;
  } catch {
    return GOOGLE_BASE_URL;
  }
}

export function parseOrigins(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean)
  );
}

export function readConfig(env: Env): { config: Config } | { missing: string[] } {
  const keys = [
    ...new Set(
      (env.GEMINI_API_KEYS ?? "")
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
    ),
  ];
  const tokenSecrets = parseTokenSecrets(env.INSTALL_TOKEN_SECRET);
  const ipHashSecret = env.IP_HASH_SECRET ?? "";

  const missing: string[] = [];
  if (keys.length === 0) missing.push("GEMINI_API_KEYS");
  if (tokenSecrets.length === 0) missing.push("INSTALL_TOKEN_SECRET");
  if (ipHashSecret.length < 32) missing.push("IP_HASH_SECRET");
  if (missing.length > 0) return { missing };

  const model = env.GEMINI_MODEL && /^[A-Za-z0-9._-]{1,80}$/.test(env.GEMINI_MODEL)
    ? env.GEMINI_MODEL
    : DEFAULT_MODEL;
  const thinking = env.GEMINI_THINKING_BUDGET;

  return {
    config: {
      keys,
      tokenSecrets,
      ipHashSecret,
      model,
      baseUrl: resolveBaseUrl(env.GEMINI_BASE_URL),
      thinkingBudget: thinking !== undefined && thinking !== "" ? intVar(thinking, 0, -1, 32_768) : null,
      dailyQuota: intVar(env.AI_DAILY_QUOTA, 7, 1, 1_000),
      burstLimit: intVar(env.AI_BURST_LIMIT, 5, 1, 1_000),
      ipDailyLimit: intVar(env.AI_IP_DAILY_LIMIT, 100, 1, 100_000),
      ipInstallLimit: intVar(env.AI_IP_INSTALL_LIMIT, 15, 1, 10_000),
      globalDailyCap: intVar(env.AI_GLOBAL_DAILY_CAP, 450, 1, 10_000_000),
    },
  };
}
