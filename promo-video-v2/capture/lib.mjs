import { createRequire } from 'module';
const require = createRequire('/root/lemo-opuscar/package.json');
export const { chromium } = require('playwright-core');
const FIXED = "Today we ship the new version, which is really important and a lot more helpful for everyone who writes long, messy notes every day.";
export const AI_INIT = `(() => {
  const FIXED = ${JSON.stringify(FIXED)};
  const of = window.fetch.bind(window);
  window.__AI_DELAY__ = 60;
  window.__AI_REQ__ = [];
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.includes('notepad-pro-ai')) return of(input, init);
    const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const quota = { limit: 7, remaining: 6, resetAt: new Date(Date.now() + 8.64e7).toISOString() };
    if (url.endsWith('/v1/install')) return J({ token: 'v1.demo' });
    if (url.endsWith('/v1/quota')) return J({ quota });
    const body = JSON.parse(init.body); window.__AI_REQ__.push(body);
    const answer = window.__AI_ANSWER__ || FIXED;
    const words = answer.split(/(?<= )/);
    const enc = new TextEncoder();
    const stream = new ReadableStream({ async start(c) {
      for (const w of words) { await new Promise(r => setTimeout(r, window.__AI_DELAY__)); c.enqueue(enc.encode('event: delta\\ndata: ' + JSON.stringify({ text: w }) + '\\n\\n')); }
      c.enqueue(enc.encode('event: done\\ndata: ' + JSON.stringify({ quota, truncated: false }) + '\\n\\n')); c.close();
    }});
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
})();`;
export async function open(opts = {}) {
  const browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
  const ctx = await browser.newContext({ viewport: { width: opts.w ?? 1440, height: opts.h ?? 900 }, deviceScaleFactor: opts.dsf ?? 1.5, colorScheme: 'dark' });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await page.addInitScript(AI_INIT);
  if (opts.seed) await page.addInitScript(`window.__CAPTURE_SEED__ = ${JSON.stringify(opts.seed)};`);
  await page.goto('http://localhost:1420/capture.html');
  await page.waitForSelector('.ProseMirror', { timeout: 20000 });
  await page.waitForTimeout(800);
  return { browser, page };
}
