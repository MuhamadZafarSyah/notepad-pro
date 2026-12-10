// Records real Notepad Pro UI sequences (frames + pointer positions) for the film.
import { open } from './lib.mjs';
import fs from 'fs';
const OUT = process.argv[2] || '/home/claude/np2/cap';
const only = process.argv[3];
const DSF = 1.5;
const DRAFT = "Today we ship the new version wich is realy importent and alot more helpfull for everyone who writes long messy notes every day and";
const t = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text });
const doc = (...c) => JSON.stringify({ type: 'doc', content: c });
const p = (...c) => ({ type: 'paragraph', content: c.length ? c : undefined });
const h1 = (s) => ({ type: 'heading', attrs: { level: 1 }, content: [t(s)] });
const SECRET = p(t('Staging API key: '), t('sk-live-9f2c81a7d4e0b6', [{ type: 'secret' }]));
const manifest = fs.existsSync(`${OUT}/manifest.json`) ? JSON.parse(fs.readFileSync(`${OUT}/manifest.json`)) : {};

function rec(page, name) {
  fs.mkdirSync(`${OUT}/${name}`, { recursive: true });
  const frames = []; let ptr = null; const t0 = Date.now();
  const api = {
    async shot(note = '', extra = {}) {
      const f = String(frames.length).padStart(3, '0') + '.jpg';
      await page.screenshot({ path: `${OUT}/${name}/${f}`, type: 'jpeg', quality: 88, caret: 'initial' });
      frames.push({ f, ms: Date.now() - t0, ptr: ptr ? [ptr[0] * DSF, ptr[1] * DSF] : null, note, ...extra });
    },
    async move(x, y, steps = 1) { await page.mouse.move(x, y, { steps }); ptr = [x, y]; },
    setPtr(v) { ptr = v; },
    save() { manifest[name] = frames; fs.writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1)); console.log(name, frames.length); },
  };
  return api;
}
const box = async (loc) => { const b = await loc.boundingBox(); return b ? [b.x, b.y, b.width, b.height] : null; };
const centre = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
const wait = (page, ms) => page.waitForTimeout(ms);

// ── main session: AI, palette, mermaid, zen
if (only === 'secret') {
  const CLEAN = "Today we ship the new version, which is really important and a lot more helpful for everyone who writes long, messy notes every day.";
  const { browser, page } = await open({ w: 1280, h: 780, dsf: DSF, seed: { n1: doc(h1('Launch notes v2'), p(t(CLEAN)), SECRET), zoom: 150 } });
  const r = rec(page, 'secret');
  const pp = await box(page.locator('.ProseMirror p').first());
  await page.mouse.click(pp[0] + 3, pp[1] + 10); await page.keyboard.press('Home'); await page.keyboard.press('Control+Shift+End'); await wait(page, 150);
  await r.shot('selected');
  await page.keyboard.press('Control+j');
  for (let k = 0; k < 6; k++) { await wait(page, 50); await r.shot('open'); }
  await wait(page, 300); await r.shot('secret');
  manifest.secretNote = await box(page.locator('text=/Secret text is sent as/').first()).catch(() => null);
  manifest.secretPill = await box(page.locator('.ProseMirror p').nth(1)).catch(() => null);
  if (manifest.secretNote) manifest.secretNote = manifest.secretNote.map(v => v * DSF);
  if (manifest.secretPill) manifest.secretPill = manifest.secretPill.map(v => v * DSF);
  r.save();
  await browser.close();
}
if (!only || only === 'main') {
  const { browser, page } = await open({ w: 1280, h: 780, dsf: DSF, seed: { n1: doc(h1('Launch notes v2'), p(), SECRET), zoom: 150 } });
  // A: typing the draft
  let r = rec(page, 'type');
  const para = page.locator('.ProseMirror p').first();
  const pb = await box(para);
  await page.mouse.click(pb[0] + 5, pb[1] + pb[3] / 2);
  await r.shot('start');
  for (let i = 0; i < DRAFT.length; i++) { await page.keyboard.type(DRAFT[i]); if (i % 2 === 1 || i === DRAFT.length - 1) await r.shot('', { n: i + 1 }); }
  // word rects for spelling squiggles
  const typos = await page.evaluate(() => {
    const el = document.querySelector('.ProseMirror p'); const node = el.firstChild; const txt = node.textContent; const out = [];
    for (const w of ['wich', 'realy', 'importent', 'alot', 'helpfull']) { const i = txt.indexOf(w); const rg = document.createRange(); rg.setStart(node, i); rg.setEnd(node, i + w.length); const b = rg.getBoundingClientRect(); out.push({ w, i: i + w.length, rect: [b.x, b.y, b.width, b.height] }); }
    return out;
  });
  manifest.typos = typos.map(o => ({ ...o, rect: o.rect.map(v => v * DSF) }));
  r.save();
  // B: drag-select the paragraph, bubble menu
  r = rec(page, 'select');
  const ends = await page.evaluate(() => { const el = document.querySelector('.ProseMirror p'); const node = el.firstChild; const rg = document.createRange(); rg.setStart(node, 0); rg.setEnd(node, 1); const a = rg.getBoundingClientRect(); rg.setStart(node, node.length - 1); rg.setEnd(node, node.length); const b = rg.getBoundingClientRect(); return [a.x, a.y + a.height / 2, b.right, b.y + b.height / 2]; });
  await page.mouse.click(ends[0] + 3, ends[1]); await page.keyboard.press('Home'); await page.keyboard.press('Home');
  r.setPtr([ends[0] - 2, ends[1] + 8]); await r.shot('at start');
  const selEnd = () => page.evaluate(() => { const s = window.getSelection(); const rg = s.getRangeAt(0).cloneRange(); rg.collapse(false); const b = rg.getClientRects()[0] || rg.getBoundingClientRect(); return [b.x, b.y + b.height / 2]; });
  for (let k = 0; k < 40; k++) {
    await page.keyboard.press('Control+Shift+ArrowRight');
    const e = await selEnd(); r.setPtr([e[0] + 2, e[1] + 8]);
    const done = await page.evaluate(() => { const s = window.getSelection(); return s.toString().trim().endsWith('every day and'); });
    await r.shot('drag');
    if (done) break;
  }
  for (let k = 0; k < 6; k++) { await wait(page, 60); await r.shot('bubble'); }
  manifest.bubble = await box(page.locator('text=Ask AI').first()).catch(() => null);
  r.save();
  // C: Ctrl+J, hover the actions, Fix spelling, stream, Replace
  r = rec(page, 'ai');
  await r.move(ends[2] - 200, ends[3] + 140, 4); await r.shot('before');
  await page.keyboard.press('Control+j');
  for (let k = 0; k < 6; k++) { await wait(page, 45); await r.shot('open'); }
  const item = (s) => page.locator(`[role="dialog"] >> text="${s}"`).first();
  manifest.aiPanel = await box(page.locator('[role="dialog"]').first()).catch(() => null);
  for (const s of ['Improve writing', 'Summarize', 'Translate', 'Fix spelling & grammar']) {
    const b = await box(item(s)); if (!b) { console.log('missing', s); continue; }
    const c = centre(b); await r.move(c[0] + 10, c[1] + 4, 8); await wait(page, 40); await r.shot('hover ' + s);
  }
  await page.evaluate(() => { window.__AI_DELAY__ = 230; });
  await page.mouse.down(); await r.shot('press'); await page.mouse.up();
  for (let k = 0; k < 34; k++) { await wait(page, 170); await r.shot('stream'); }
  await wait(page, 300); await r.shot('result');
  const rep = page.locator('[role="dialog"] button:has-text("Replace")').first();
  const rb = await box(rep); console.log('replace', rb);
  if (rb) { const c = centre(rb); await r.move(c[0], c[1], 10); await r.shot('hover replace'); await page.mouse.down(); await r.shot('press replace'); await page.mouse.up(); }
  for (let k = 0; k < 8; k++) { await wait(page, 60); await r.shot('replaced'); }
  r.save();
  await page.keyboard.press('Escape'); await wait(page, 200);
  // E: Ctrl+K palette
  r = rec(page, 'palette');
  await page.mouse.click(700, 600); await page.mouse.move(1270, 770); await r.setPtr(null);
  await page.keyboard.press('Control+k');
  for (let k = 0; k < 5; k++) { await wait(page, 50); await r.shot('open'); }
  for (const ch of 'sync') { await page.keyboard.type(ch); await wait(page, 60); await r.shot('type'); }
  await wait(page, 200); await r.shot('typed');
  await page.keyboard.press('Enter');
  for (let k = 0; k < 6; k++) { await wait(page, 60); await r.shot('opened'); }
  r.save();
  // F: Mermaid preview
  r = rec(page, 'mermaid');
  await r.shot('code');
  await page.keyboard.press('Control+Shift+M');
  for (let k = 0; k < 16; k++) { await wait(page, 100); await r.shot('preview'); }
  manifest.mermaidSvg = await box(page.locator('.winpad-mermaid svg').first()).catch(() => null);
  r.save();
  await page.keyboard.press('Control+Shift+M'); await wait(page, 200);
  // G: Zen
  r = rec(page, 'zen');
  await page.keyboard.press('Control+1'); await wait(page, 300);
  await r.shot('before');
  await page.keyboard.press('F11');
  for (let k = 0; k < 8; k++) { await wait(page, 50); await r.shot('zen'); }
  const lastP = page.locator('.ProseMirror p').last(); const lb = await box(lastP);
  if (lb) { await page.mouse.click(lb[0] + lb[2] - 2, lb[1] + lb[3] / 2); await page.keyboard.press('End'); await page.keyboard.press('Enter'); }
  const ZL = 'Focus. One more paragraph, then ship it.';
  for (let i = 0; i < ZL.length; i++) { await page.keyboard.type(ZL[i]); if (i % 2 === 1 || i === ZL.length - 1) await r.shot('zen type'); }
  for (let k = 0; k < 4; k++) { await wait(page, 120); await r.shot('zen hold'); }
  r.save();
  await page.keyboard.press('Escape'); await wait(page, 300);
  // I: hero (sidebar, clean note)
  r = rec(page, 'hero'); await page.keyboard.press('Control+1'); await wait(page, 200); await page.mouse.click(1200, 700); await r.shot('hero'); r.save();
  await browser.close();
}
// ── H: small window, Always on Top
if (!only || only === 'aot') {
  const { browser, page } = await open({ w: 720, h: 470, dsf: 2, seed: { tabs: ['n3'], active: 'n3', sidebar: false, zoom: 130 } });
  const r = rec(page, 'aot');
  await page.mouse.click(600, 400); await r.setPtr(null); await r.shot('unpinned');
  const pin = page.locator('button[title="Pin Window on Top"]').first(); const b = await box(pin); console.log('pin', b);
  const c = centre(b); await r.move(c[0] - 120, c[1] + 160); await r.shot('approach');
  await r.move(c[0], c[1], 10); await wait(page, 60); await r.shot('hover');
  await page.mouse.down(); await r.shot('press'); await page.mouse.up();
  for (let k = 0; k < 4; k++) { await wait(page, 60); await r.shot('pinned'); }
  manifest.pinBox = b.map(v => v * 2);
  r.save();
  await browser.close();
}
