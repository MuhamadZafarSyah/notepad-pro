import { test } from "node:test";
import assert from "node:assert/strict";
import { issueToken, keyedHash, parseTokenSecrets, verifyToken } from "../src/token.ts";

const S1 = "k1:" + "a".repeat(40);
const S2 = "k2:" + "b".repeat(40);

test("a fresh token verifies and returns its installId", async () => {
  const secrets = parseTokenSecrets(S1);
  const { token, installId } = await issueToken(secrets, Date.now());
  assert.match(token, /^v1\.k1\.[A-Za-z0-9_-]{22}\.\d+\.[A-Za-z0-9_-]{43}$/);
  assert.equal(await verifyToken(secrets, token), installId);
});

test("tampered or forged tokens are rejected", async () => {
  const secrets = parseTokenSecrets(S1);
  const { token } = await issueToken(secrets, Date.now());
  const parts = token.split(".");

  const otherId = [...parts];
  otherId[2] = "A".repeat(22);
  assert.equal(await verifyToken(secrets, otherId.join(".")), null);

  const otherSig = [...parts];
  otherSig[4] = "B".repeat(43);
  assert.equal(await verifyToken(secrets, otherSig.join(".")), null);

  const fromOtherSecret = await issueToken(parseTokenSecrets("k1:" + "z".repeat(40)), Date.now());
  assert.equal(await verifyToken(secrets, fromOtherSecret.token), null);

  assert.equal(await verifyToken(secrets, "garbage"), null);
  assert.equal(await verifyToken(secrets, token + "x".repeat(300)), null);
});

test("rotation: new tokens use the first secret, old tokens still verify", async () => {
  const old = await issueToken(parseTokenSecrets(S1), Date.now());
  const rotated = parseTokenSecrets(`${S2},${S1}`);
  const fresh = await issueToken(rotated, Date.now());
  assert.ok(fresh.token.startsWith("v1.k2."));
  assert.equal(await verifyToken(rotated, old.token), old.installId);
  assert.equal(await verifyToken(parseTokenSecrets(S2), old.token), null, "dropping k1 revokes its tokens");
});

test("short or malformed secrets are ignored", () => {
  assert.deepEqual(parseTokenSecrets("k1:short"), []);
  assert.deepEqual(parseTokenSecrets("no-separator"), []);
  assert.equal(parseTokenSecrets(`bad kid:${"x".repeat(40)},${S1}`).length, 1);
});

test("keyed hash is stable and does not contain the input", async () => {
  const a = await keyedHash("s".repeat(32), "203.0.113.7");
  assert.equal(a, await keyedHash("s".repeat(32), "203.0.113.7"));
  assert.notEqual(a, await keyedHash("t".repeat(32), "203.0.113.7"));
  assert.ok(!a.includes("203"));
});
