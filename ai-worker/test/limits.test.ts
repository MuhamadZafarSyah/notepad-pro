import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BURST_WINDOW_MS,
  commitInstall,
  DAY_MS,
  hitCounter,
  IDEMPOTENCY_MS,
  installQuota,
  ipBucket,
  nextResetIso,
  normalizeCounter,
  normalizeInstall,
  orderKeys,
  releaseInstall,
  RESERVATION_TTL_MS,
  reserveInstall,
  setCooldown,
  unhitCounter,
} from "../src/limits.ts";

const T0 = Date.UTC(2026, 11, 10, 8, 0, 0);

test("quota allows the daily limit, then refuses", () => {
  const s = normalizeInstall(undefined, T0);
  for (let i = 0; i < 7; i++) {
    assert.equal(reserveInstall(s, T0, `r${i}`, 7, 100), null);
    commitInstall(s, T0, `r${i}`);
  }
  assert.equal(reserveInstall(s, T0, "r7", 7, 100), "QUOTA_EXHAUSTED");
  assert.deepEqual(installQuota(s, T0, 7), { limit: 7, remaining: 0, resetAt: nextResetIso(T0) });
});

test("only one request may run at a time", () => {
  const s = normalizeInstall(undefined, T0);
  assert.equal(reserveInstall(s, T0, "a", 7, 100), null);
  assert.equal(reserveInstall(s, T0, "b", 7, 100), "REQUEST_IN_PROGRESS");
  assert.equal(reserveInstall(s, T0, "a", 7, 100), "DUPLICATE_REQUEST");
  assert.equal(installQuota(s, T0, 7).remaining, 6, "a pending reservation is shown as used");
});

test("release gives the unit back without charging", () => {
  const s = normalizeInstall(undefined, T0);
  reserveInstall(s, T0, "a", 7, 100);
  releaseInstall(s, "a");
  assert.equal(installQuota(s, T0, 7).remaining, 7);
  assert.equal(reserveInstall(s, T0, "b", 7, 100), null);
});

test("a committed requestId cannot be charged twice within the idempotency window", () => {
  const s = normalizeInstall(undefined, T0);
  reserveInstall(s, T0, "a", 7, 100);
  commitInstall(s, T0, "a");
  assert.equal(reserveInstall(s, T0 + 1_000, "a", 7, 100), "DUPLICATE_REQUEST");
  const later = T0 + IDEMPOTENCY_MS + 1;
  normalizeInstall(s, later);
  assert.equal(reserveInstall(s, later, "a", 7, 100), null);
});

test("an abandoned reservation expires", () => {
  const s = normalizeInstall(undefined, T0);
  reserveInstall(s, T0, "a", 7, 100);
  const later = T0 + RESERVATION_TTL_MS + 1;
  normalizeInstall(s, later);
  assert.equal(reserveInstall(s, later, "b", 7, 100), null);
});

test("burst limit counts attempts in a sliding minute, including released ones", () => {
  const s = normalizeInstall(undefined, T0);
  for (let i = 0; i < 5; i++) {
    assert.equal(reserveInstall(s, T0 + i, `r${i}`, 7, 5), null);
    releaseInstall(s, `r${i}`);
  }
  assert.equal(reserveInstall(s, T0 + 10, "r5", 7, 5), "RATE_LIMITED");
  const later = T0 + BURST_WINDOW_MS + 10;
  normalizeInstall(s, later);
  assert.equal(reserveInstall(s, later, "r6", 7, 5), null);
});

test("usage resets at 00:00 UTC", () => {
  const s = normalizeInstall(undefined, T0);
  reserveInstall(s, T0, "a", 7, 100);
  commitInstall(s, T0, "a");
  const nextDay = Date.UTC(2026, 11, 11, 0, 0, 1);
  normalizeInstall(s, nextDay);
  assert.equal(installQuota(s, nextDay, 7).remaining, 7);
  assert.equal(nextResetIso(T0), "2026-12-11T00:00:00.000Z");
});

test("daily counters stop at the limit and reset the next day", () => {
  const c = normalizeCounter(undefined, T0);
  assert.equal(hitCounter(c, "install", 3), true);
  assert.equal(hitCounter(c, "install", 3), true);
  assert.equal(hitCounter(c, "install", 3), true);
  assert.equal(hitCounter(c, "install", 3), false);
  unhitCounter(c, "install");
  assert.equal(hitCounter(c, "install", 3), true);
  const next = normalizeCounter(c, T0 + DAY_MS);
  assert.equal(hitCounter(next, "install", 3), true);
});

test("keys rotate round-robin and cooled-down keys are skipped", () => {
  const k = { cooldowns: {}, rr: 0 };
  const fps = ["a", "b", "c"];
  assert.deepEqual(orderKeys(k, T0, fps), [0, 1, 2]);
  assert.deepEqual(orderKeys(k, T0, fps), [1, 2, 0]);
  setCooldown(k, T0, "c", 60_000);
  assert.deepEqual(orderKeys(k, T0, fps), [0, 1]);
  setCooldown(k, T0, "a", 60_000);
  setCooldown(k, T0, "b", 60_000);
  assert.deepEqual(orderKeys(k, T0, fps), []);
  assert.deepEqual(orderKeys(k, T0 + 60_001, fps).length, 3);
});

test("IPv6 addresses are counted per /64, IPv4 per address", () => {
  const a = ipBucket("2001:db8:abcd:12:1111:2222:3333:4444");
  assert.equal(a, "2001:db8:abcd:12::/64");
  assert.equal(ipBucket("2001:0db8:abcd:0012:ffff::1"), a);
  assert.equal(ipBucket("2001:DB8:ABCD:12::"), a);
  assert.notEqual(ipBucket("2001:db8:abcd:13::1"), a);
  assert.equal(ipBucket("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(ipBucket("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(ipBucket("203.0.113.7"), "203.0.113.7");
  assert.equal(ipBucket("unknown"), "unknown");
});
