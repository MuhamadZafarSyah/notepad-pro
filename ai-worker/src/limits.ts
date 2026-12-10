// Pure quota and rate-limit logic. No Cloudflare imports, so it can be unit-tested in Node.

export const DAY_MS = 86_400_000;
export const BURST_WINDOW_MS = 60_000;
/** A reservation older than this is treated as abandoned (worker crashed or was evicted). */
export const RESERVATION_TTL_MS = 120_000;
/** A committed requestId is remembered this long, so a client retry is not charged twice. */
export const IDEMPOTENCY_MS = 300_000;

export interface Quota {
  limit: number;
  remaining: number;
  resetAt: string;
}

export type ReserveCode =
  | "QUOTA_EXHAUSTED"
  | "RATE_LIMITED"
  | "REQUEST_IN_PROGRESS"
  | "DUPLICATE_REQUEST";

export interface InstallState {
  day: string;
  used: number;
  active: { requestId: string; since: number } | null;
  recent: number[];
  committed: Record<string, number>;
}

export interface CounterState {
  day: string;
  counts: Record<string, number>;
}

export interface KeyState {
  cooldowns: Record<string, number>;
  rr: number;
}

/**
 * The unit per-IP limits count. An IPv6 user normally controls a whole /64 (2^64 addresses), so
 * counting full addresses would let one person rotate past every per-IP limit.
 */
export function ipBucket(ip: string): string {
  const raw = ip.trim().toLowerCase();
  if (!raw.includes(":")) return raw;
  // IPv4-mapped IPv6 (::ffff:1.2.3.4) is really an IPv4 client.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(raw);
  if (mapped) return mapped[1];

  const [head, tail] = raw.split("::", 2) as [string, string | undefined];
  const headGroups = head ? head.split(":") : [];
  let groups: string[];
  if (tail === undefined) {
    groups = headGroups;
  } else {
    const tailGroups = tail ? tail.split(":") : [];
    const fill = Math.max(0, 8 - headGroups.length - tailGroups.length);
    groups = [...headGroups, ...Array<string>(fill).fill("0"), ...tailGroups];
  }
  if (groups.length < 4 || groups.slice(0, 4).some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return raw;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function nextResetIso(now: number): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

export function normalizeInstall(state: InstallState | undefined, now: number): InstallState {
  const s: InstallState = state ?? { day: utcDay(now), used: 0, active: null, recent: [], committed: {} };
  const today = utcDay(now);
  if (s.day !== today) {
    s.day = today;
    s.used = 0;
  }
  if (s.active && now - s.active.since > RESERVATION_TTL_MS) {
    s.active = null;
  }
  s.recent = s.recent.filter((t) => now - t < BURST_WINDOW_MS);
  for (const [id, at] of Object.entries(s.committed)) {
    if (now - at >= IDEMPOTENCY_MS) delete s.committed[id];
  }
  return s;
}

/** Reserves one unit of quota. Returns null on success, or the reason it was refused. */
export function reserveInstall(
  s: InstallState,
  now: number,
  requestId: string,
  dailyLimit: number,
  burstLimit: number
): ReserveCode | null {
  if (s.committed[requestId] !== undefined) return "DUPLICATE_REQUEST";
  if (s.active) {
    return s.active.requestId === requestId ? "DUPLICATE_REQUEST" : "REQUEST_IN_PROGRESS";
  }
  if (s.used >= dailyLimit) return "QUOTA_EXHAUSTED";
  if (s.recent.length >= burstLimit) return "RATE_LIMITED";
  s.active = { requestId, since: now };
  s.recent.push(now);
  return null;
}

/** Charges the reservation. Counts even if the reservation expired, because Gemini already answered. */
export function commitInstall(s: InstallState, now: number, requestId: string): void {
  if (s.active?.requestId === requestId) s.active = null;
  s.used += 1;
  s.committed[requestId] = now;
}

/** Gives the reservation back without charging. Burst history is kept on purpose. */
export function releaseInstall(s: InstallState, requestId: string): void {
  if (s.active?.requestId === requestId) s.active = null;
}

export function installQuota(s: InstallState, now: number, dailyLimit: number): Quota {
  const pending = s.active ? 1 : 0;
  return {
    limit: dailyLimit,
    remaining: Math.max(0, dailyLimit - s.used - pending),
    resetAt: nextResetIso(now),
  };
}

export function normalizeCounter(state: CounterState | undefined, now: number): CounterState {
  const today = utcDay(now);
  if (!state || state.day !== today) return { day: today, counts: {} };
  return state;
}

/** Increments `name` if it is below `limit`. Returns false when the limit is reached. */
export function hitCounter(s: CounterState, name: string, limit: number): boolean {
  const current = s.counts[name] ?? 0;
  if (current >= limit) return false;
  s.counts[name] = current + 1;
  return true;
}

export function unhitCounter(s: CounterState, name: string): void {
  const current = s.counts[name] ?? 0;
  if (current > 0) s.counts[name] = current - 1;
}

/** Returns key indexes to try, starting at the next round-robin position and skipping cooled-down keys. */
export function orderKeys(k: KeyState, now: number, fingerprints: string[]): number[] {
  for (const [fp, until] of Object.entries(k.cooldowns)) {
    if (until <= now) delete k.cooldowns[fp];
  }
  const n = fingerprints.length;
  if (n === 0) return [];
  const start = k.rr % n;
  k.rr = (k.rr + 1) % 1_000_000;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const idx = (start + i) % n;
    if ((k.cooldowns[fingerprints[idx]] ?? 0) <= now) out.push(idx);
  }
  return out;
}

export function setCooldown(k: KeyState, now: number, fingerprint: string, ms: number): void {
  k.cooldowns[fingerprint] = Math.max(k.cooldowns[fingerprint] ?? 0, now + ms);
}
