import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";
import {
  commitInstall,
  DAY_MS,
  hitCounter,
  installQuota,
  normalizeCounter,
  normalizeInstall,
  orderKeys,
  releaseInstall,
  reserveInstall,
  setCooldown,
  unhitCounter,
  type CounterState,
  type InstallState,
  type KeyState,
  type Quota,
  type ReserveCode,
} from "./limits.ts";

interface Stored {
  install?: InstallState;
  counter?: CounterState;
  keys?: KeyState;
}

/**
 * One instance per name: "install:<id>", "ip:<hash>" or "global".
 * A Durable Object handles one request at a time per instance, and every method below
 * changes state synchronously before awaiting, so reservations cannot race.
 */
export class Limiter extends DurableObject<Env> {
  private s: Stored = {};

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get<Stored>("s")) ?? {};
    });
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put("s", this.s);
    // Idle instances delete themselves after two days.
    await this.ctx.storage.setAlarm(Date.now() + 2 * DAY_MS);
  }

  async alarm(): Promise<void> {
    this.s = {};
    await this.ctx.storage.deleteAll();
  }

  // --- per install ---

  async reserve(
    requestId: string,
    dailyLimit: number,
    burstLimit: number
  ): Promise<{ code: ReserveCode | null; quota: Quota }> {
    const now = Date.now();
    const inst = (this.s.install = normalizeInstall(this.s.install, now));
    const code = reserveInstall(inst, now, requestId, dailyLimit, burstLimit);
    await this.persist();
    return { code, quota: installQuota(inst, now, dailyLimit) };
  }

  async commit(requestId: string, dailyLimit: number): Promise<Quota> {
    const now = Date.now();
    const inst = (this.s.install = normalizeInstall(this.s.install, now));
    commitInstall(inst, now, requestId);
    await this.persist();
    return installQuota(inst, now, dailyLimit);
  }

  async release(requestId: string): Promise<void> {
    const inst = (this.s.install = normalizeInstall(this.s.install, Date.now()));
    releaseInstall(inst, requestId);
    await this.persist();
  }

  async quota(dailyLimit: number): Promise<Quota> {
    const now = Date.now();
    const inst = (this.s.install = normalizeInstall(this.s.install, now));
    return installQuota(inst, now, dailyLimit);
  }

  // --- daily counters (per IP and global) ---

  async hit(name: string, limit: number): Promise<boolean> {
    const counter = (this.s.counter = normalizeCounter(this.s.counter, Date.now()));
    const ok = hitCounter(counter, name, limit);
    if (ok) await this.persist();
    return ok;
  }

  async unhit(name: string): Promise<void> {
    const counter = (this.s.counter = normalizeCounter(this.s.counter, Date.now()));
    unhitCounter(counter, name);
    await this.persist();
  }

  // --- API key rotation (global instance) ---

  async pickKeys(fingerprints: string[]): Promise<number[]> {
    const keys = (this.s.keys ??= { cooldowns: {}, rr: 0 });
    const order = orderKeys(keys, Date.now(), fingerprints);
    await this.persist();
    return order;
  }

  async cooldown(fp: string, ms: number): Promise<void> {
    const keys = (this.s.keys ??= { cooldowns: {}, rr: 0 });
    setCooldown(keys, Date.now(), fp, ms);
    await this.persist();
  }
}
