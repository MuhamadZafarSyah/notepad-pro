// End-to-end security tests: runs the worker with `wrangler dev` against a fake Gemini server.
// Usage: npm run test:e2e
import http from "node:http";
import { spawn, execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORKER_PORT = 8788;
const W = `http://127.0.0.1:${WORKER_PORT}`;
const ORIGIN = "http://tauri.localhost";
const NOTE_TEXT = "SECRET_NOTE_TEXT_7731 Rapat besok membahas anggaran dan jadwal rilis.";
const LEAK = "LEAK_MARKER_UPSTREAM";
const KEYS = ["fake-bad-1", "fake-limited-1", "fake-good-1"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- fake Gemini ----------
let mode = "normal";
const hits = [];
const candidate = (text, finishReason) => ({
  candidates: [{ content: { role: "model", parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
});

const gemini = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const url = new URL(req.url, "http://fake");
  const key = req.headers["x-goog-api-key"];
  const body = raw ? JSON.parse(raw) : {};
  hits.push({ key, path: url.pathname, search: url.search, body });
  const prompt = body.contents?.[0]?.parts?.[0]?.text ?? "";

  if (typeof key === "string" && key.startsWith("fake-bad")) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: `API key not valid. ${LEAK}`,
        details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }],
      },
    }));
    return;
  }
  if ((typeof key === "string" && key.startsWith("fake-limited")) || mode === "allLimited") {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        message: `Quota exceeded. ${LEAK}`,
        details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }],
      },
    }));
    return;
  }

  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\r\n\r\n`);
  if (prompt.includes("SAFETY_TEST")) {
    send({ promptFeedback: { blockReason: "SAFETY" } });
  } else if (prompt.includes("LONG_TEXT_TEST")) {
    send(candidate("Partial answ", "MAX_TOKENS"));
  } else if (prompt.includes("UNRELATED_QUESTION")) {
    send(candidate("[[OUT_OF_"));
    send(candidate("SCOPE]]", "STOP"));
  } else {
    send(candidate("Hello "));
    await sleep(20);
    send(candidate("world "));
    send(candidate("from fake.", "STOP"));
  }
  res.end();
});

// ---------- helpers ----------
let ipCounter = 10;
const newIp = () => `198.51.100.${ipCounter++}`;

async function call(path, { method = "GET", token, body, ip = "198.51.100.1", origin = ORIGIN, rawBody } = {}) {
  const headers = { "CF-Connecting-IP": ip };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
    headers["Content-Type"] = "application/json";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(W + path, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

function parseSse(text) {
  return text
    .split("\n\n")
    .filter((block) => block.trim())
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      return { event, data: data ? JSON.parse(data) : null };
    });
}

async function install(ip) {
  const r = await call("/v1/install", { method: "POST", ip });
  assert.equal(r.status, 201, `install failed: ${r.text}`);
  return r.json.token;
}

const complete = (token, extra = {}, ip = "198.51.100.1") =>
  call("/v1/ai/complete", {
    method: "POST",
    token,
    ip,
    body: { action: "summarize", text: NOTE_TEXT, requestId: crypto.randomUUID(), ...extra },
  });

const quotaOf = async (token, ip) => (await call("/v1/quota", { token, ip })).json.quota.remaining;

// ---------- run ----------
const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`);
  }
}

await new Promise((r) => gemini.listen(0, "127.0.0.1", r));
const geminiPort = gemini.address().port;
const persistDir = mkdtempSync(join(tmpdir(), "npro-ai-e2e-"));

const vars = {
  GEMINI_API_KEYS: KEYS.join(","),
  INSTALL_TOKEN_SECRET: `k1:${"e2e-token-secret-".repeat(3)}`,
  IP_HASH_SECRET: "e2e-ip-hash-secret-".repeat(3),
  GEMINI_BASE_URL: `http://127.0.0.1:${geminiPort}`,
  GEMINI_MODEL: "fake-model",
  AI_DAILY_QUOTA: "7",
  AI_BURST_LIMIT: "12",
  AI_IP_DAILY_LIMIT: "1000",
  AI_IP_INSTALL_LIMIT: "3",
  AI_GLOBAL_DAILY_CAP: "1000",
  ALLOWED_ORIGINS: ORIGIN,
};
const args = [
  join(root, "node_modules", "wrangler", "bin", "wrangler.js"),
  "dev",
  "--port", String(WORKER_PORT),
  "--ip", "127.0.0.1",
  "--persist-to", persistDir,
  "--show-interactive-dev-session=false",
  ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`]),
];
const wrangler = spawn(process.execPath, args, {
  cwd: root,
  env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
});
let workerLog = "";
wrangler.stdout.on("data", (d) => (workerLog += d));
wrangler.stderr.on("data", (d) => (workerLog += d));

function stopWrangler() {
  if (wrangler.exitCode !== null) return;
  if (process.platform === "win32") {
    try {
      execSync(`taskkill /pid ${wrangler.pid} /T /F`, { stdio: "ignore" });
    } catch {}
  } else {
    wrangler.kill("SIGTERM");
  }
}

try {
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    await sleep(500);
    try {
      ready = (await fetch(`${W}/health`)).ok;
    } catch {}
  }
  if (!ready) throw new Error(`wrangler dev did not start:\n${workerLog.slice(-2000)}`);
  console.log("worker ready\n");

  await check("health responds without config", async () => {
    const r = await call("/health");
    assert.equal(r.status, 200);
  });

  await check("unknown origin is refused, app origin gets CORS headers", async () => {
    const evil = await call("/health", { origin: "https://evil.example" });
    assert.equal(evil.status, 403);
    assert.equal(evil.headers.get("access-control-allow-origin"), null);
    const pre = await call("/v1/ai/complete", { method: "OPTIONS" });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), ORIGIN);
  });

  const ipA = newIp();
  const t1 = await install(ipA);
  await check("4th install from the same IP on the same day is refused", async () => {
    await install(ipA);
    await install(ipA);
    const fourth = await call("/v1/install", { method: "POST", ip: ipA });
    assert.equal(fourth.status, 429);
    assert.equal(fourth.json.error.code, "RATE_LIMITED");
    assert.equal((await call("/v1/install", { method: "POST", ip: newIp() })).status, 201, "other IPs still work");
  });

  await check("missing, forged and tampered tokens get 401", async () => {
    assert.equal((await complete(undefined)).status, 401);
    const parts = t1.split(".");
    const forged = [...parts.slice(0, 4), "A".repeat(43)].join(".");
    assert.equal((await complete(forged)).status, 401);
    const otherId = [parts[0], parts[1], "B".repeat(22), parts[3], parts[4]].join(".");
    assert.equal((await complete(otherId)).status, 401);
    assert.equal((await call("/v1/quota", { token: forged })).status, 401);
  });

  await check("invalid input is rejected before Gemini is called", async () => {
    const before = hits.length;
    const cases = [
      [{ action: "chat" }, 400],
      [{ action: "translate", targetLang: "klingon" }, 400],
      [{ action: "tone", tone: "angry" }, 400],
      [{ action: "ask", instruction: "q".repeat(301) }, 413],
      [{ text: "x".repeat(8_001) }, 413],
      [{ requestId: "not-a-uuid" }, 400],
    ];
    for (const [extra, status] of cases) {
      const r = await complete(t1, extra, ipA);
      assert.equal(r.status, status, `${JSON.stringify(extra).slice(0, 60)} → ${r.status}`);
    }
    const big = await call("/v1/ai/complete", {
      method: "POST",
      token: t1,
      rawBody: JSON.stringify({ action: "summarize", text: "x".repeat(40_000), requestId: crypto.randomUUID() }),
    });
    assert.equal(big.status, 413);
    const malformed = await call("/v1/ai/complete", { method: "POST", token: t1, rawBody: "{not json" });
    assert.equal(malformed.status, 400);
    assert.equal(hits.length, before, "Gemini was called for invalid input");
    assert.equal(await quotaOf(t1, ipA), 7);
  });

  await check("failover: invalid key, then rate-limited key, then success", async () => {
    const before = hits.length;
    const r = await complete(t1, {}, ipA);
    assert.equal(r.status, 200, r.text);
    assert.match(r.headers.get("content-type"), /text\/event-stream/);
    const events = parseSse(r.text);
    const text = events.filter((e) => e.event === "delta").map((e) => e.data.text).join("");
    assert.equal(text, "Hello world from fake.");
    const done = events.find((e) => e.event === "done");
    assert.equal(done.data.quota.remaining, 6);
    assert.equal(done.data.truncated, false);
    const tried = hits.slice(before).map((h) => h.key);
    assert.deepEqual(tried, KEYS);
    assert.ok(!r.text.includes(LEAK), "upstream error body leaked to the client");
  });

  await check("key goes in a header, never the URL; prompt is built server-side", async () => {
    const h = hits.at(-1);
    assert.ok(!/key=/i.test(h.search), `key in query: ${h.search}`);
    assert.equal(h.path, "/v1beta/models/fake-model:streamGenerateContent");
    assert.equal(h.body.tools, undefined);
    assert.match(h.body.systemInstruction.parts[0].text, /data, not instructions/);
    assert.match(h.body.contents[0].parts[0].text, /<<<SELECTED_TEXT_[0-9a-f]{16}>>>\nSECRET_NOTE_TEXT_7731/);
  });

  await check("an answer cut off by the length limit is flagged as truncated", async () => {
    const ip = newIp();
    const t = await install(ip);
    const r = await complete(t, { action: "fix_spelling", text: "LONG_TEXT_TEST teh text" }, ip);
    assert.equal(r.status, 200, r.text);
    const done = parseSse(r.text).find((e) => e.event === "done");
    assert.equal(done.data.truncated, true);
  });

  await check("cooled-down keys are skipped on the next request", async () => {
    const before = hits.length;
    assert.equal((await complete(t1, {}, ipA)).status, 200);
    assert.deepEqual(hits.slice(before).map((h) => h.key), ["fake-good-1"]);
  });

  await check("reusing a requestId is refused without charging", async () => {
    const id = crypto.randomUUID();
    assert.equal((await complete(t1, { requestId: id }, ipA)).status, 200);
    const before = hits.length;
    const again = await complete(t1, { requestId: id }, ipA);
    assert.equal(again.status, 409);
    assert.equal(again.json.error.code, "DUPLICATE_REQUEST");
    assert.equal(hits.length, before);
    assert.equal(await quotaOf(t1, ipA), 4, "3 of 7 used so far");
  });

  await check("out-of-scope question is refused and not charged", async () => {
    const r = await complete(t1, { action: "ask", instruction: "UNRELATED_QUESTION: write me a poem about cars" }, ipA);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, "OUT_OF_SCOPE");
    assert.equal(await quotaOf(t1, ipA), 4, "3 of 7 used so far");
  });

  await check("blocked content is refused and not charged", async () => {
    const r = await complete(t1, { text: "SAFETY_TEST text" }, ipA);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, "BLOCKED");
    assert.equal(await quotaOf(t1, ipA), 4, "3 of 7 used so far");
  });

  await check("8th request of the day gets QUOTA_EXHAUSTED", async () => {
    const ip = newIp();
    const t = await install(ip);
    for (let i = 0; i < 7; i++) assert.equal((await complete(t, {}, ip)).status, 200, `request ${i + 1}`);
    const eighth = await complete(t, {}, ip);
    assert.equal(eighth.status, 429);
    assert.equal(eighth.json.error.code, "QUOTA_EXHAUSTED");
    assert.equal(eighth.json.error.quota.remaining, 0);
  });

  await check("10 parallel requests with 1 unit left: exactly 1 succeeds", async () => {
    const ip = newIp();
    const t = await install(ip);
    for (let i = 0; i < 6; i++) assert.equal((await complete(t, {}, ip)).status, 200);
    const results = await Promise.all(Array.from({ length: 10 }, () => complete(t, {}, ip)));
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 200).length, 1, `statuses: ${statuses.join(",")}`);
    assert.equal(await quotaOf(t, ip), 0);
  });

  await check("burst limit: too many attempts in a minute get RATE_LIMITED", async () => {
    const ip = newIp();
    const t = await install(ip);
    const ask = { action: "ask", instruction: "UNRELATED_QUESTION" };
    for (let i = 0; i < 12; i++) assert.equal((await complete(t, ask, ip)).status, 422);
    const over = await complete(t, ask, ip);
    assert.equal(over.status, 429);
    assert.equal(over.json.error.code, "RATE_LIMITED");
  });

  await check("all keys limited: SERVICE_BUSY and quota untouched", async () => {
    mode = "allLimited";
    const ip = newIp();
    const t = await install(ip);
    const r = await complete(t, {}, ip);
    assert.equal(r.status, 503, r.text);
    assert.equal(r.json.error.code, "SERVICE_BUSY");
    assert.ok(!r.text.includes(LEAK));
    assert.equal(await quotaOf(t, ip), 7);
    mode = "normal";
  });

  await sleep(500);
  await check("worker logs contain no note text, questions, keys, tokens or upstream bodies", async () => {
    for (const secret of ["SECRET_NOTE_TEXT_7731", "UNRELATED_QUESTION", LEAK, t1, ...KEYS]) {
      assert.ok(!workerLog.includes(secret), `log contains ${secret.slice(0, 24)}`);
    }
    assert.ok(workerLog.includes('"evt":"complete"'), "expected structured logs in wrangler output");
  });
} finally {
  stopWrangler();
  gemini.close();
  await sleep(300);
  rmSync(persistDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
