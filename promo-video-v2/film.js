// film.js — "Notepad Pro 2.0" update film (Dark Tech Keynote, sequel to the v1.5 launch film).
// The app on screen is the real Notepad Pro frontend, captured frame by frame (cap2/, see capture/capture.mjs).
// Every frame is a pure function of t.
import * as E from './engine.js';
const { clamp, lerp, seg, ss, eo, ei, eio, back, spring, mulberry, TAU, PAL, W, H, rr, font, rgba } = E;

E.setAccent('#4D9DFF');
const ACC = '#4D9DFF', ACC_SOFT = '#9CC4FF', RED = '#FF5A52';

export let TL = null, LINES = [], VODUR = {}, MAN = {}, IMG = {};
export function setup(tl, lines, dur, man, img) { TL = tl; LINES = lines; VODUR = dur || {}; MAN = man || {}; IMG = img || {}; }
const BEAT = 0.6;

// ───────────────────────── helpers ─────────────────────────
const txt = (g, s, x, y, px, wt = 500, fam = 'ui', col = PAL.text, align = 'left', base = 'alphabetic') => {
  g.font = font(px, wt, fam); g.fillStyle = col; g.textAlign = align; g.textBaseline = base; g.fillText(s, x, y);
};
const tw = (g, s, px, wt = 500, fam = 'ui') => { g.font = font(px, wt, fam); return g.measureText(s).width; };
const pop = (t, t0, d = 0.24) => back(seg(t, t0, t0 + d), 1.3);
const blink = (t, solidUntil = -1) => (t < solidUntil ? 1 : ((t % BEAT) < BEAT * 0.6 ? 1 : 0));
function stage(g, o = {}) { E.bg(g, o); E.grid(g, { ox: o.ox ?? 960, oy: o.oy ?? 540, scale: o.scale ?? 1, alpha: o.gridA ?? 1 }); }
function cam(g, c) { g.setTransform(1, 0, 0, 1, 0, 0); g.translate(W / 2 + (c.sx || 0), H / 2); g.rotate(c.rot || 0); g.scale(c.z, c.z); g.translate(-c.x, -c.y); }
// eased keyframes: [[t, x, y, z], ...]
function kf(list, t) {
  if (t <= list[0][0]) return { x: list[0][1], y: list[0][2], z: list[0][3] };
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (t < b[0]) { const u = eio(seg(t, a[0], b[0])); return { x: lerp(a[1], b[1], u), y: lerp(a[2], b[2], u), z: lerp(a[3], b[3], u) }; }
  }
  const l = list[list.length - 1]; return { x: l[1], y: l[2], z: l[3] };
}
// frame from keyframes [[t, index], ...] (holds, then steps through indices linearly)
function fk(list, t) {
  if (t <= list[0][0]) return list[0][1];
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (t < b[0]) return Math.round(lerp(a[1], b[1], seg(t, a[0], b[0])));
  }
  return list[list.length - 1][1];
}
const img = (seq, i) => { const L = IMG[seq] || []; return L[clamp(Math.round(i), 0, L.length - 1)]; };
const fr = (seq, i) => { const L = MAN[seq] || []; return L[clamp(Math.round(i), 0, L.length - 1)] || {}; };

function crtOff(g, p, cx, cy, fn) {
  if (p >= 1) return;
  const sy = p < 0.55 ? lerp(1, 0.006, ei(p / 0.55)) : 0.006, sx = p < 0.55 ? 1 : lerp(1, 0.002, ei((p - 0.55) / 0.45));
  const [c, b] = E.buf('crt'); fn(b);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.translate(cx, cy); g.scale(sx, sy); g.translate(-cx, -cy);
  g.drawImage(c, 0, 0);
  if (p > 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.6 * seg(p, 0.3, 0.6); g.drawImage(c, 0, 0); }
  g.restore();
  if (p > 0.45) { g.save(); E.glow(g, cx, cy, 160 * (1 - p) + 20, '#ffffff', 0.25 * (1 - p)); g.restore(); }
}
function keycap(g, x, y, label, p, press = 0, px = 22) {
  const w = Math.max(px * 2.9, tw(g, label, px, 600) + px * 1.6), h = px * 2.9, dy = press * px * 0.22;
  if (p <= 0) return w;
  g.save(); g.globalAlpha *= clamp(p * 1.5); g.translate(x, y); g.scale(lerp(0.8, 1, p), lerp(0.8, 1, p));
  g.fillStyle = 'rgba(0,0,0,.5)'; rr(g, -w / 2, -h / 2 + px * 0.36, w, h, px * 0.55); g.fill();
  E.panel(g, -w / 2, -h / 2 + dy, w, h, { r: px * 0.55, fill: PAL.surf3, shadow: 0.6 });
  if (press > 0.4) { g.strokeStyle = rgba(ACC, 0.9 * press); g.lineWidth = 1.5; rr(g, -w / 2 + 0.5, -h / 2 + dy + 0.5, w - 1, h - 1, px * 0.55); g.stroke(); E.glow(g, 0, dy, w * 0.7, ACC, 0.14 * press); }
  txt(g, label, 0, dy + 1, px, 600, 'ui', PAL.text, 'center', 'middle');
  g.restore();
  return w;
}
// key combination in screen space: in at t0, pressed at t0+0.25, out at t1
function combo(g, t, labels, cx, cy, t0, t1, px = 22) {
  if (t < t0 || t > t1) return;
  const p = Math.min(pop(t, t0, 0.22), 1 - seg(t, t1 - 0.2, t1)), press = seg(t, t0 + 0.22, t0 + 0.3) * (1 - seg(t, t0 + 0.6, t0 + 0.75));
  const ws = labels.map(l => Math.max(px * 2.9, tw(g, l, px, 600) + px * 1.6)), gap = px * 2, total = ws.reduce((a, b) => a + b, 0) + gap * (labels.length - 1);
  let x = cx - total / 2;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  labels.forEach((l, i) => {
    keycap(g, x + ws[i] / 2, cy, l, p, press, px);
    x += ws[i];
    if (i < labels.length - 1) { g.save(); g.globalAlpha = clamp(p); txt(g, '+', x + gap / 2, cy + 2, px * 1.2, 500, 'ui', PAL.dim, 'center', 'middle'); g.restore(); x += gap; }
  });
  g.restore();
}
function arrow(g, x, y, s = 1, press = 0) {
  g.save(); g.translate(x, y); g.scale(s * (1 - 0.12 * press), s * (1 - 0.12 * press));
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 30); g.lineTo(8, 23); g.lineTo(13.5, 35); g.lineTo(18.5, 33); g.lineTo(13, 21.5); g.lineTo(23, 21.5); g.closePath();
  g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 10; g.shadowOffsetY = 3;
  g.fillStyle = '#F4F6FA'; g.fill(); g.shadowColor = 'transparent'; g.strokeStyle = '#0A0B0F'; g.lineWidth = 1.6; g.stroke();
  g.restore();
}
function ripple(g, x, y, t, t0, s = 1) {
  const p = seg(t, t0, t0 + 0.5); if (p <= 0 || p >= 1) return;
  g.save(); g.strokeStyle = rgba(ACC, 0.8 * (1 - p)); g.lineWidth = 2.5 / s; g.beginPath(); g.arc(x, y, (8 + 34 * eo(p)) / s, 0, TAU); g.stroke(); g.restore();
}
// section label chip (screen space, top-left): like the mono labels of the first film
function label(g, t, text, key, t0, t1) {
  if (t < t0 || t > t1) return;
  const a = Math.min(pop(t, t0, 0.3), 1 - seg(t, t1 - 0.25, t1));
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = clamp(a * 1.5);
  const x = 72 - (1 - clamp(a)) * 30, y = 66;
  g.font = font(20, 600, 'mono'); const w1 = g.measureText(text).width;
  g.font = font(19, 500, 'mono'); const w2 = key ? g.measureText(key).width : 0;
  const w = 58 + w1 + (key ? w2 + 34 : 0), h = 50;
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 30; g.fillStyle = 'rgba(12,14,19,.86)'; rr(g, x, y, w, h, h / 2); g.fill(); g.shadowColor = 'transparent';
  g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 1; rr(g, x + 0.5, y + 0.5, w - 1, h - 1, h / 2); g.stroke();
  g.fillStyle = ACC; g.shadowColor = rgba(ACC, 0.9); g.shadowBlur = 12; g.beginPath(); g.arc(x + 27, y + h / 2, 5.5, 0, TAU); g.fill(); g.shadowColor = 'transparent';
  txt(g, text, x + 44, y + h / 2 + 1, 20, 600, 'mono', PAL.text, 'left', 'middle');
  if (key) { const kx = x + 44 + w1 + 16; g.fillStyle = 'rgba(255,255,255,.08)'; rr(g, kx, y + 11, w2 + 18, h - 22, 7); g.fill(); txt(g, key, kx + 9, y + h / 2 + 1, 19, 500, 'mono', ACC_SOFT, 'left', 'middle'); }
  g.restore();
}

// ───────────────────────── the real app, drawn as a floating window ─────────────────────────
const APP = { x: 210, y: 83, w: 1500 };                     // main capture (1920×1170 px) → world
APP.s = APP.w / 1920; APP.h = 1170 * APP.s;
const P = (px, py, R = APP) => [R.x + px * R.s, R.y + py * R.s];   // capture px → world
function appWin(g, im, R, o = {}) {
  const { alpha = 1, glowA = 0, r = 12, fade = null, fadeA = 0 } = o;
  if (!im) return;
  g.save(); g.globalAlpha *= alpha;
  g.save(); g.shadowColor = glowA > 0 ? rgba(ACC, 0.45 * glowA) : 'rgba(0,0,0,.62)'; g.shadowBlur = glowA > 0 ? 70 : 90; g.shadowOffsetY = glowA > 0 ? 0 : 34;
  g.fillStyle = '#1F1F1F'; rr(g, R.x, R.y, R.w, R.h, r); g.fill(); g.restore();
  g.save(); rr(g, R.x, R.y, R.w, R.h, r); g.clip();
  g.drawImage(im, R.x, R.y, R.w, R.h);
  if (fade && fadeA > 0) { g.globalAlpha *= fadeA; g.drawImage(fade, R.x, R.y, R.w, R.h); }
  g.restore();
  g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.14)'; rr(g, R.x + 0.5, R.y + 0.5, R.w - 1, R.h - 1, r); g.stroke();
  g.restore();
}
function sweep(g, R, p, a = 0.09, wdt = 260) {
  if (p <= 0 || p >= 1) return;
  g.save(); rr(g, R.x, R.y, R.w, R.h, 12); g.clip();
  const sx = lerp(R.x - wdt * 2, R.x + R.w + wdt * 2, p), gr = g.createLinearGradient(sx - wdt, R.y, sx + wdt, R.y + R.h * 0.3);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(R.x, R.y, R.w, R.h); g.restore();
}
function squiggle(g, x0, x1, y, p, s) {
  if (p <= 0) return;
  g.save(); g.strokeStyle = RED; g.lineWidth = 2.2 * s; g.beginPath();
  const xe = lerp(x0, x1, eo(p));
  for (let x = x0; x <= xe; x += 1.5 * s) { const yy = y + Math.sin((x - x0) / (3 * s)) * 2.4 * s; x === x0 ? g.moveTo(x, yy) : g.lineTo(x, yy); }
  g.stroke(); g.restore();
}

// ───────────────────────── 0–6.0 opening: the v1 ending, now 2.0 ─────────────────────────
const WM_PX = 132;
function wmLayout(g) { const w = tw(g, 'Notepad Pro', WM_PX, 650); const pill = 236; const x0 = 960 - (w + 56 + pill) / 2; return { x0, w, pill, base: 560 }; }
function wordmarkTo(g, t, L, n) {
  g.font = font(WM_PX, 650); if (g.letterSpacing !== undefined) g.letterSpacing = `${-0.03 * WM_PX}px`;
  g.fillStyle = PAL.text; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('Notepad Pro'.slice(0, n), L.x0, L.base);
  const cw = g.measureText('Notepad Pro'.slice(0, n)).width;
  if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
  return cw;
}
const OPEN_KEYS = [...'Notepad Pro'].map((_, i) => 0.62 + i * 0.075);
function openScene(g, t) {
  stage(g, { cool: lerp(0.3, 0.9, seg(t, 0, 2)), lift: lerp(0.6, 1, seg(t, 0, 2)), gridA: seg(t, 0.2, 1.4) });
  const push = lerp(1, 1.06, ss(seg(t, 0, 5.4)));
  g.save(); g.translate(960, 540); g.scale(push, push); g.translate(-960, -540);
  const L = wmLayout(g);
  const n = OPEN_KEYS.filter(x => t >= x).length;
  let cw = 0;
  if (t < 1.8) cw = wordmarkTo(g, t, L, n);
  else {
    const [c, b] = E.buf('wm'); b.font = font(WM_PX, 650); if (b.letterSpacing !== undefined) b.letterSpacing = `${-0.03 * WM_PX}px`;
    b.fillStyle = PAL.text; b.textBaseline = 'alphabetic'; b.fillText('Notepad Pro', L.x0, L.base); if (b.letterSpacing !== undefined) b.letterSpacing = '0px';
    g.drawImage(c, 0, 0); E.lightReveal(g, c, 0, 0, W, H, seg(t, 1.8, 3.0), { base: 0, soft: 260, glint: 0.55, angle: 0.25, keep: 0 });
    cw = L.w;
  }
  // caret follows the typing, then waits after the name
  const cx = L.x0 + cw + 30, cy = L.base - WM_PX * 0.36;
  // 2.0 pill: scrambled digits roll in (as the "45+" did in the first film)
  const pq = pop(t, 3.6, 0.3);
  let caretX = cx;
  if (t >= 3.6 && pq > 0.001) {
    const px0 = L.x0 + L.w + 56;
    g.save(); g.globalAlpha = clamp(pq * 2); g.translate(px0 + L.pill / 2, cy); g.scale(lerp(0.6, 1, pq), lerp(0.6, 1, pq));
    g.shadowColor = rgba(ACC, 0.75); g.shadowBlur = 50; g.fillStyle = ACC; rr(g, -L.pill / 2, -76, L.pill, 152, 38); g.fill(); g.shadowColor = 'transparent';
    const gr = g.createLinearGradient(0, -76, 0, 76); gr.addColorStop(0, 'rgba(255,255,255,.28)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = gr; rr(g, -L.pill / 2, -76, L.pill, 152, 38); g.fill();
    E.scramble(g, '2.0', 0, 40, t, [3.95, 3.95, 4.2], { px: 118, wt: 700, fam: 'disp', color: '#0A0B0F', align: 'center', tracking: -0.02 });
    g.restore();
    caretX = px0 + L.pill + 34;
  }
  const slide = eo(seg(t, 3.6, 3.85));
  const kx = lerp(cx, caretX, slide);
  let sx = 1, sy = 1; if (t > 5.0) { const a = ss(seg(t, 5.0, 5.35)); sy = lerp(1, 1.35, a); sx = lerp(1, 0.8, a); }
  E.caret(g, kx, cy, WM_PX * 0.86, { on: t < 1.8 ? 1 : blink(t), glow: 1, sx, sy, wr: 1 / 11 });
  g.restore();
}
function openCollapse(g, t) {   // 5.4–6.0: the name squashes into its caret, then the window opens from it
  stage(g, { cool: 0.8 });
  crtOff(g, seg(t, 5.4, 5.75), 960, 560 - WM_PX * 0.36, (b) => { b.clearRect(0, 0, W, H); openScene(b, 5.399); });
  if (t > 5.65) E.caret(g, 960, 560 - WM_PX * 0.36, 96 * seg(t, 5.65, 5.8), { glow: 1, wr: 1 / 11 });
}

// ───────────────────────── 6.0–24.0 draft → select → AI ─────────────────────────
const TYPE_N = () => (MAN.type || []).length;
const typeIdx = t => Math.floor(seg(t, 6.45, 10.9) * (TYPE_N() - 1));
function typoTimes() {
  const F = MAN.type || [], out = [];
  for (const ty of (MAN.typos || [])) { const k = F.findIndex(f => (f.n || 0) >= ty.i); const tt = lerp(6.45, 10.9, k / Math.max(1, F.length - 1)); out.push(Math.ceil((tt + 0.05) / BEAT) * BEAT); }
  return out;
}
// AI frame keyframes (indices from cap2/manifest.json "ai")
const AI_KF = [[14.3, 0], [14.32, 1], [14.62, 6], [16.2, 6], [16.25, 7], [17.25, 7], [17.3, 8], [18.15, 8], [18.2, 9], [19.75, 9], [19.8, 10], [20.4, 10], [20.45, 11], [20.55, 12], [22.3, 36], [22.35, 46], [22.75, 46], [22.8, 47], [23.05, 47], [23.08, 48], [23.12, 49], [23.6, 56]];
function draftScene(g, t) {
  stage(g, { cool: 0.8 });
  const ex = seg(t, 6.0, 6.38);
  const cam0 = kf([[6.0, 960, 540, 1], [6.38, 960, 540, 1], [7.0, 690, 330, 1.55], [9.6, 980, 350, 1.55], [11.2, 900, 360, 1.3], [12.0, 900, 360, 1.3],
    [13.6, 940, 360, 1.32], [14.3, 920, 400, 1.25], [15.0, 760, 540, 1.6], [19.9, 760, 520, 1.6], [20.6, 735, 480, 1.85], [22.6, 735, 480, 1.85], [23.1, 860, 380, 1.4], [24.0, 860, 380, 1.4]], t);
  // Dutch tilt rising with the mess, resolving at the selection (as in the first film)
  const rot = lerp(0, 0.012, seg(t, 8.0, 11.5)) * (1 - seg(t, 12.0, 12.8)) + Math.sin(t * 2.1) * 0.0012 * seg(t, 9.0, 11.5) * (1 - seg(t, 12, 12.6));
  g.save(); cam(g, { ...cam0, rot });
  let im, seq = 'type', idx = 0;
  if (t < 12.0) { idx = t < 6.45 ? 0 : typeIdx(t); im = img('type', idx); }
  else if (t < 14.3) { seq = 'select'; idx = t < 13.6 ? Math.round(lerp(0, 25, seg(t, 12.15, 13.5))) : Math.round(lerp(26, 30, seg(t, 13.6, 13.9))); im = img('select', idx); }
  else { seq = 'ai'; idx = fk(AI_KF, t); im = img('ai', idx); }
  // window expands out of the caret (6.0–6.38)
  let R = { ...APP };
  if (ex < 1) { const q = eo(ex), from = [960, 540 - WM_PX * 0.36, 8, 8]; R = { x: lerp(from[0], APP.x, q), y: lerp(from[1], APP.y, q), w: lerp(from[2], APP.w, q), h: lerp(from[3], APP.h, q), s: APP.s }; }
  appWin(g, im, R, { alpha: clamp(ex * 3) });
  // spelling squiggles (WebView2 spellcheck), until the AI replaces the text
  if (t > 6.4 && t < 23.12) {
    const TT = typoTimes();
    (MAN.typos || []).forEach((ty, k) => { const [x, y, w, h] = ty.rect; const [a, b] = P(x, y + h - 3); squiggle(g, a, a + w * APP.s, b, seg(t, TT[k], TT[k] + 0.22), APP.s); });
  }
  // pointer
  const f = fr(seq, idx);
  if (t >= 12.0 && f.ptr) {
    const [px, py] = P(f.ptr[0], f.ptr[1]);
    let x = px, y = py;
    // glide between hover targets instead of jumping
    if (seq === 'ai') { const prev = fr('ai', Math.max(0, idx - 1)); if (prev.ptr) { const [qx, qy] = P(prev.ptr[0], prev.ptr[1]); const near = AI_KF.find(k => k[1] === idx); const u = near ? eo(seg(t, near[0] - 0.25, near[0])) : 1; x = lerp(qx, px, u); y = lerp(qy, py, u); } }
    const press = (seq === 'ai' && (idx === 11 || idx === 48)) ? 1 : 0;
    const alpha = seq === 'ai' && idx >= 12 && idx < 47 ? 0 : 1;
    if (alpha > 0) arrow(g, x, y, 1 / cam0.z * 1.15, press);
  }
  if (seq === 'ai') { const [rx, ry] = P(...(fr('ai', 11).ptr || [0, 0])); ripple(g, rx, ry, t, 20.45, cam0.z); const [qx, qy] = P(...(fr('ai', 48).ptr || [0, 0])); ripple(g, qx, qy, t, 23.08, cam0.z); }
  // replaced: light sweep over the paragraph
  sweep(g, APP, seg(t, 23.1, 23.9), 0.12, 200);
  g.restore();
  combo(g, t, ['Ctrl', 'J'], 960, 880, 13.95, 15.2, 26);
  label(g, t, 'AI ASSISTANT', 'Ctrl+J', 14.4, 23.9);
}

// ───────────────────────── 24.0–28.8 secret text stays hidden ─────────────────────────
function secretScene(g, t) {
  stage(g, { cool: 0.8 });
  const n = MAN.secretNote || [472, 472, 397, 26], sp = MAN.secretPill || [388, 346, 1480, 49];
  const [nx, ny] = P(n[0] + n[2] / 2, n[1] + n[3] / 2);
  const c = kf([[24.0, 860, 380, 1.4], [24.6, 860, 400, 1.4], [25.6, nx + 40, ny - 20, 2.7], [27.6, nx + 60, ny - 20, 2.85], [28.8, nx + 60, ny - 20, 2.95]], t);
  g.save(); cam(g, c);
  const idx = t < 24.5 ? 0 : Math.round(lerp(1, 7, seg(t, 24.5, 24.9)));
  appWin(g, img('secret', idx), APP);
  // highlight ring around the real notice
  const hp = seg(t, 25.6, 26.0);
  if (hp > 0) {
    const [x0, y0] = P(n[0] - 34, n[1] - 8); const w = (n[2] + 44) * APP.s, h = (n[3] + 16) * APP.s;
    g.save(); g.strokeStyle = rgba(ACC, 0.95 * hp); g.lineWidth = 2 / c.z; g.shadowColor = rgba(ACC, 0.8); g.shadowBlur = 14; rr(g, x0, y0, w * eo(hp) + 0.01, h, 6); g.stroke(); g.restore();
  }
  // the secret in the note glows too
  const gp = seg(t, 24.9, 25.4) * (1 - seg(t, 25.5, 25.9));
  if (gp > 0) { const [x0, y0] = P(sp[0] + 220, sp[1]); g.save(); E.glow(g, x0 + 140, y0 + 18, 160, ACC, 0.25 * gp); g.restore(); }
  g.restore();
  label(g, t, 'SECRETS SENT AS [HIDDEN]', null, 24.3, 28.6);
}

// ───────────────────────── 28.8–34.2 Ctrl+K command palette ─────────────────────────
const PAL_KF = [[29.3, 0], [29.55, 4], [30.4, 4], [30.45, 5], [30.65, 6], [30.85, 7], [31.05, 8], [31.3, 9], [32.15, 9], [32.2, 10], [32.6, 15]];
function whipBlur(g, draw, p, dist) {   // whip pan: a fast horizontal slide with motion blur
  const k = Math.sin(Math.PI * clamp(p)), dir = 1 - eio(clamp(p));
  g.save(); g.translate(dist * (dir - 0.5) * 2 * 0.5, 0); g.filter = `blur(${(k * 14).toFixed(1)}px)`; draw(); g.restore(); g.filter = 'none';
}
function paletteScene(g, t) {
  stage(g, { cool: 0.8, ox: 960 - 300 * eo(seg(t, 28.8, 29.2)) });
  const c = kf([[28.8, 1260, 400, 1.25], [29.2, 960, 380, 1.18], [29.6, 960, 300, 1.45], [31.6, 960, 260, 1.5], [32.2, 960, 300, 1.45], [32.8, 960, 520, 1.05], [34.2, 960, 520, 1.03]], t);
  g.save(); cam(g, c);
  const idx = t < 29.3 ? 0 : fk(PAL_KF, t);
  const base = t < 29.3 ? img('hero', 0) : img('palette', idx);
  const wp = seg(t, 28.8, 29.2);
  if (wp < 1) whipBlur(g, () => appWin(g, base, APP), wp, 420); else appWin(g, base, APP);
  g.restore();
  combo(g, t, ['Ctrl', 'K'], 960, 880, 29.05, 30.3, 26);
  combo(g, t, ['Enter'], 960, 880, 31.85, 32.5, 26);
  label(g, t, 'COMMAND PALETTE', 'Ctrl+K', 29.4, 34.0);
}

// ───────────────────────── 34.2–40.2 Mermaid preview ─────────────────────────
function mermaidScene(g, t) {
  stage(g, { cool: 0.8 });
  const sv = MAN.mermaidSvg || [281, 276, 816, 66];   // CSS px
  const s = 1.5, [ax, ay] = P(sv[0] * s, sv[1] * s), [bx] = P((sv[0] + sv[2]) * s, 0);
  const cy = ay + sv[3] * s * APP.s / 2;
  const c = kf([[34.2, 960, 520, 1.03], [34.9, 900, 470, 1.22], [35.4, ax + 120, cy, 1.55], [38.6, bx - 120, cy, 1.6], [39.6, 960, cy + 40, 1.3], [40.2, 960, 500, 1.15]], t);
  g.save(); cam(g, c);
  const idx = t < 34.95 ? 0 : t < 35.25 ? 1 : 3 + Math.round(13 * seg(t, 35.25, 36.5));
  const fade = t >= 35.2 && t < 35.45 ? img('mermaid', 1) : null;
  appWin(g, img('mermaid', idx), APP, { fade, fadeA: 1 - seg(t, 35.2, 35.45) });
  // nodes light up left to right, one per beat
  const NODE_T = [35.4, 36.0, 36.6, 37.2];
  NODE_T.forEach((nt, i) => {
    const p = seg(t, nt, nt + 0.5); if (p <= 0 || p >= 1) return;
    const x = lerp(ax, bx, [0.1, 0.36, 0.63, 0.9][i]);
    g.save(); E.glow(g, x, cy, 110 * (0.6 + 0.4 * p), ACC, 0.32 * Math.sin(Math.PI * p)); g.restore();
  });
  sweep(g, APP, seg(t, 37.6, 38.8), 0.08, 240);
  g.restore();
  combo(g, t, ['Ctrl', 'Shift', 'M'], 960, 880, 34.55, 35.6, 26);
  label(g, t, 'MERMAID PREVIEW', 'Ctrl+Shift+M', 34.8, 40.0);
}

// ───────────────────────── 40.2–46.8 Zen mode ─────────────────────────
const ZEN_BG = '#272727', ZEN_OFF = 250;
// the Zen capture is drawn as a taller full-screen window: top strip (Exit Zen pill) stays, the text drops to mid-screen
function zenImg(g, im, R, offP) {
  if (!im) return;
  const s = R.w / 1920, off = ZEN_OFF * offP * s, dx = 40 * offP * s;
  g.save(); rr(g, R.x, R.y, R.w, R.h, 12 * (1 - offP)); g.clip();
  g.fillStyle = ZEN_BG; g.fillRect(R.x, R.y, R.w, R.h);
  g.drawImage(im, 0, 0, 1920, 1170, R.x + dx, R.y + off, R.w, 1170 * s);
  if (offP > 0) {   // keep the real "Exit Zen" pill in the top-right corner
    g.fillStyle = ZEN_BG; g.fillRect(R.x + 1600 * s + dx, R.y + off, 330 * s, 90 * s);
    g.drawImage(im, 1600, 0, 320, 90, R.x + 1600 * s, R.y, 320 * s, 90 * s);
  }
  g.restore();
}
function zenScene(g, t) {
  const p = eio(seg(t, 41.1, 41.6));
  stage(g, { cool: 0.8 * (1 - p), gridA: 1 - p, dark: 0.3 * p });
  const full = { x: 77, y: 0, w: W * 0.92, h: H };
  const R = { x: lerp(APP.x, full.x, p), y: lerp(APP.y, full.y, p), w: lerp(APP.w, full.w, p), h: lerp(APP.h, full.h, p) }; R.s = R.w / 1920;
  const push = lerp(1, 1.04, ss(seg(t, 41.6, 46.8)));
  if (p > 0.97) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = seg(p, 0.97, 1); g.fillStyle = ZEN_BG; g.fillRect(0, 0, W, H); g.restore(); }
  g.save(); cam(g, { x: 960, y: lerp(540, 500, p), z: lerp(1.03, 1, p) * push });
  const idx = t < 42.6 ? 8 : 9 + Math.round(19 * seg(t, 42.6, 45.2)) + (t > 45.4 ? Math.round(4 * seg(t, 45.4, 46.2)) : 0);
  if (t < 41.15) {
    const a = 1 - seg(t, 41.0, 41.15);
    appWin(g, img('zen', 0), APP, { alpha: a });
  } else {
    g.save(); g.globalAlpha = seg(t, 41.1, 41.25);
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 80 * (1 - p); g.fillStyle = ZEN_BG; rr(g, R.x, R.y, R.w, R.h, 12 * (1 - p)); g.fill(); g.shadowColor = 'transparent';
    zenImg(g, img('zen', idx), R, p);
    g.restore();
  }
  g.restore();
  combo(g, t, ['F11'], 960, 860, 40.45, 41.5, 40);
  label(g, t, 'ZEN MODE', 'F11', 41.7, 46.5);
}

// ───────────────────────── 46.8–52.8 Always on top ─────────────────────────
const BW = { x: 150, y: 120, w: 1240, h: 760 };
const AOT = { x: 1010, y: 452, w: 780 }; AOT.s = AOT.w / 1440; AOT.h = 940 * AOT.s;
function browserWin(g, t, focus) {
  E.panel(g, BW.x, BW.y, BW.w, BW.h, { r: 12, fill: '#1A1C21', stroke: focus ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.07)' });
  g.save(); rr(g, BW.x, BW.y, BW.w, BW.h, 12); g.clip();
  g.fillStyle = focus ? '#24262C' : '#17191D'; g.fillRect(BW.x, BW.y, BW.w, 50);
  g.fillStyle = focus ? '#1A1C21' : 'rgba(255,255,255,.03)'; rr(g, BW.x + 16, BW.y + 10, 230, 40, 8); g.fill(); txt(g, 'API reference', BW.x + 36, BW.y + 31, 15, 500, 'ui', focus ? PAL.text : PAL.dim, 'left', 'middle');
  g.fillStyle = 'rgba(255,255,255,.05)'; rr(g, BW.x + 16, BW.y + 62, BW.w - 32, 36, 18); g.fill(); txt(g, 'docs.example.dev/v2/notes', BW.x + 40, BW.y + 81, 15, 500, 'mono', PAL.mute, 'left', 'middle');
  const scroll = 360 * eio(seg(t, 50.3, 52.2));
  g.beginPath(); g.rect(BW.x, BW.y + 110, BW.w, BW.h - 110); g.clip(); g.translate(0, -scroll);
  const R = mulberry(31); let y = BW.y + 150;
  for (let k = 0; k < 16; k++) {
    if (k % 4 === 0) { g.fillStyle = 'rgba(255,255,255,.18)'; rr(g, BW.x + 60, y, 280 + R() * 180, 22, 6); g.fill(); y += 50; }
    else if (k % 4 === 3) { g.fillStyle = '#121418'; rr(g, BW.x + 60, y, 720, 120, 10); g.fill(); for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? 'rgba(151,195,174,.35)' : 'rgba(156,196,255,.35)'; rr(g, BW.x + 84, y + 22 + i * 24, 200 + R() * 360, 10, 5); g.fill(); } y += 150; }
    else { for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(255,255,255,.075)'; rr(g, BW.x + 60, y + i * 24, 760 - (i === 2 ? 260 * R() : 0), 11, 5); g.fill(); } y += 92; }
  }
  g.restore();
}
function aotScene(g, t) {
  stage(g, { cool: 0.8 });
  const c = kf([[46.8, AOT.x + AOT.w / 2, AOT.y + 60, 1.9], [47.4, AOT.x + AOT.w / 2, AOT.y + 80, 1.85], [48.6, 980, 520, 1.0], [52.8, 960, 520, 0.97]], t);
  g.save(); cam(g, c);
  const focusB = t >= 50.1;
  g.save(); g.globalAlpha = seg(t, 47.6, 48.3); browserWin(g, t, focusB); g.restore();
  const idx = t < 48.1 ? (t < 47.6 ? 0 : 1 + Math.round(seg(t, 47.6, 48.05))) : t < 48.4 ? 3 : 4 + Math.round(3 * seg(t, 48.4, 49.2));
  const pinGlow = seg(t, 48.4, 48.8);
  appWin(g, img('aot', idx), AOT, { glowA: pinGlow });
  // pointer: to the pin, then onto the browser, which takes focus while the note stays on top
  const pin = MAN.pinBox || [1042, 0, 68, 76];
  const [pcx, pcy] = P(pin[0] + pin[2] / 2, pin[1] + pin[3] / 2, AOT);
  const start = [AOT.x + AOT.w * 0.55, AOT.y + AOT.h * 0.75], B = [620, 560];
  let ax, ay;
  if (t < 48.4) { const u = eio(seg(t, 47.4, 48.3)); ax = lerp(start[0], pcx, u); ay = lerp(start[1], pcy, u); }
  else { const u = eio(seg(t, 49.4, 50.05)); ax = lerp(pcx, B[0], u); ay = lerp(pcy, B[1], u); }
  if (t > 47.3) arrow(g, ax, ay, 1.15 / c.z, (t > 48.3 && t < 48.45) || (t > 50.05 && t < 50.2) ? 1 : 0);
  ripple(g, pcx, pcy, t, 48.35, c.z); ripple(g, B[0], B[1], t, 50.1, c.z);
  g.restore();
  label(g, t, 'ALWAYS ON TOP', null, 47.0, 52.5);
}

// ───────────────────────── 52.8–63.6 end ─────────────────────────
function endScene(g, t) {
  stage(g, { cool: 0.8 });
  const ep = eo(seg(t, 52.8, 53.2)), WR = { x: 960 - 430, y: 470, w: 860 }; WR.h = WR.w * 1170 / 1920;
  const R = { x: lerp(958, WR.x, ep), y: lerp(560, WR.y, ep), w: lerp(4, WR.w, ep), h: lerp(4, WR.h, ep) };
  const lift = lerp(0, -14, ss(seg(t, 53.2, 63.6)));
  g.save(); g.translate(0, lift);
  appWin(g, img('hero', 0), R, { alpha: clamp(ep * 3) });
  sweep(g, R, seg(t, 53.6, 55.0), 0.1, 220);
  g.restore();
  // name + 2.0 + caret
  const nq = pop(t, 53.0, 0.3);
  if (nq > 0) {
    g.save(); g.globalAlpha = clamp(nq * 2);
    const px = 96, w = tw(g, 'Notepad Pro', px, 650), pw = 150, x0 = 960 - (w + 30 + pw + 46) / 2, y = 232 + (1 - nq) * 10;
    g.font = font(px, 650); if (g.letterSpacing !== undefined) g.letterSpacing = `${-0.03 * px}px`;
    g.fillStyle = PAL.text; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('Notepad Pro', x0, y); if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
    g.shadowColor = rgba(ACC, 0.6); g.shadowBlur = 34; g.fillStyle = ACC; rr(g, x0 + w + 30, y - 86, pw, 98, 26); g.fill(); g.shadowColor = 'transparent';
    txt(g, '2.0', x0 + w + 30 + pw / 2, y - 36, 70, 700, 'disp', '#0A0B0F', 'center', 'middle');
    E.caret(g, x0 + w + 30 + pw + 30, y - px * 0.36, px * 0.86, { on: blink(t), wr: 1 / 11 });
    g.restore();
  }
  const tq = pop(t, 53.4, 0.3);
  if (tq > 0) { g.save(); g.globalAlpha = clamp(tq * 2); txt(g, 'Free and open source, for Windows.', 960, 318 + (1 - tq) * 10, 34, 500, 'ui', PAL.dim, 'center'); g.restore(); }
  const cq = pop(t, 58.8, 0.28);
  if (cq > 0) {
    g.save(); g.globalAlpha = clamp(cq * 2); g.translate(960, 410 - (1 - cq) * 14); g.scale(lerp(0.94, 1, cq), lerp(0.94, 1, cq));
    const lab = 'Download free', w = tw(g, lab, 28, 650) + 112;
    g.shadowColor = rgba(ACC, 0.6); g.shadowBlur = 30; g.fillStyle = ACC; rr(g, -w / 2, -32, w, 64, 32); g.fill(); g.shadowColor = 'transparent';
    g.strokeStyle = '#0A0B0F'; g.lineWidth = 3.5; g.lineCap = 'round'; const ax = -w / 2 + 46; g.beginPath(); g.moveTo(ax, -11); g.lineTo(ax, 10); g.moveTo(ax - 8, 2); g.lineTo(ax, 11); g.lineTo(ax + 8, 2); g.stroke();
    txt(g, lab, 20, 2, 28, 650, 'ui', '#0A0B0F', 'center', 'middle');
    g.restore();
  }
  // URL replaces the caption area at the bottom
  const ua = seg(t, 59.0, 59.3);
  if (ua > 0) { g.save(); g.globalAlpha = ua; txt(g, 'notepadpro.zafarsyah.my.id', 960, 1046 - 10 * (1 - ua), 34, 500, 'mono', PAL.text, 'center'); g.restore(); }
}

// ───────────────────────── captions ─────────────────────────
export function subs() {
  return LINES.map(L => {
    const t0 = TL.vo[L.id], d = VODUR[L.id] ?? 2;
    return { id: L.id, t0, t1: t0 + Math.max(1.8, d + 0.6), text: L.sub ?? L.text, onscreen: TL.onscreen.includes(L.id) };
  });
}
function captions(g, t) {
  for (const s of subs()) {
    if (s.onscreen || t < s.t0 || t > s.t1) continue;
    const a = Math.min(seg(t, s.t0, s.t0 + 0.16), 1 - seg(t, s.t1 - 0.12, s.t1));
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.setLineDash([]);
    g.font = font(36, 500); const px = Math.min(36, 36 * 1640 / g.measureText(s.text).width);
    E.toast(g, s.text, a, { px, y: H - 40, dense: 0.6 });
  }
}

// ───────────────────────── master ─────────────────────────
export const DUR = 63.6;
export function renderFilm(g, t, o = {}) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.setLineDash([]); g.filter = 'none';
  g.clearRect(0, 0, W, H);
  if (t < 5.4) openScene(g, t);
  else if (t < 6.0) openCollapse(g, t);
  else if (t < 24.0) draftScene(g, t);
  else if (t < 28.8) secretScene(g, t);
  else if (t < 34.2) paletteScene(g, t);
  else if (t < 40.2) mermaidScene(g, t);
  else if (t < 46.8) zenScene(g, t);
  else if (t < 52.8) aotScene(g, t);
  else endScene(g, t);
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  E.vignette(g, 0.5);
  if (!o.nosub) captions(g, t);
}

// ───────────────────────── readcheck texts ─────────────────────────
const ALL_TEXT = [
  { id: 'wm', text: 'Notepad Pro', t0: 1.4, t1: 5.4 },
  { id: 'two', text: '2.0', t0: 4.2, t1: 5.4, pass: true },
  { id: 'lab_ai', text: 'AI ASSISTANT Ctrl+J', t0: 14.7, t1: 23.65 },
  { id: 'lab_sec', text: 'SECRETS SENT AS [HIDDEN]', t0: 24.6, t1: 28.35 },
  { id: 'notice', text: 'Secret text is sent as [HIDDEN]. Tick to include it', t0: 25.6, t1: 28.8, pass: true },
  { id: 'lab_pal', text: 'COMMAND PALETTE Ctrl+K', t0: 29.7, t1: 33.75 },
  { id: 'lab_mer', text: 'MERMAID PREVIEW Ctrl+Shift+M', t0: 35.1, t1: 39.75 },
  { id: 'lab_zen', text: 'ZEN MODE F11', t0: 42.0, t1: 46.25 },
  { id: 'lab_aot', text: 'ALWAYS ON TOP', t0: 47.3, t1: 52.25 },
  { id: 'end', text: 'Notepad Pro 2.0', t0: 53.3, t1: 63.6 },
  { id: 'tag', text: 'Free and open source, for Windows.', t0: 53.7, t1: 63.6 },
  { id: 'cta', text: 'Download free', t0: 59.1, t1: 63.6 },
  { id: 'url', text: 'notepadpro.zafarsyah.my.id', t0: 59.3, t1: 63.6 },
];
export function texts(t) {
  return ALL_TEXT.filter(x => t >= x.t0 && t < x.t1).map(x => ({ id: x.id, text: x.text, x0: 100, y0: 100, x1: 1800, y1: 1000, ...(x.pass ? { pass: true } : {}) }));
}

// ───────────────────────── events for the mixer ─────────────────────────
export function buildEvents() {
  const ev = [];
  OPEN_KEYS.forEach(x => ev.push({ t: x, type: 'key' }));
  ev.push({ t: 1.8, type: 'sweep', d: 1.2 }, { t: 3.6, type: 'num' }, { t: 5.4, type: 'collapse' }, { t: 6.0, type: 'expand' });
  const F = MAN.type || [];
  for (let i = 1; i < F.length; i++) ev.push({ t: lerp(6.45, 10.9, i / (F.length - 1)), type: 'key', soft: 1 });
  typoTimes().forEach((x, k) => ev.push({ t: x, type: 'squig', k, pan: -0.6 + 0.3 * k }));
  ev.push({ t: 12.15, type: 'drag' });
  for (let k = 0; k < 25; k += 3) ev.push({ t: lerp(12.15, 13.5, k / 25), type: 'key', soft: 1 });
  ev.push({ t: 13.6, type: 'menu' }, { t: 14.2, type: 'keycap' }, { t: 14.32, type: 'panel' });
  [16.25, 17.3, 18.2, 19.8].forEach(x => ev.push({ t: x, type: 'menu_move' }));
  ev.push({ t: 20.45, type: 'click' }, { t: 20.55, type: 'stream', d: 1.8 }, { t: 22.35, type: 'copied' }, { t: 23.08, type: 'click' }, { t: 23.12, type: 'replace' }, { t: 23.1, type: 'sweep', d: 0.8 });
  ev.push({ t: 24.5, type: 'dialog' }, { t: 24.9, type: 'push' }, { t: 25.6, type: 'hidden' });
  ev.push({ t: 28.8, type: 'whip' }, { t: 29.3, type: 'keycap' }, { t: 29.32, type: 'dialog' });
  [30.45, 30.65, 30.85, 31.05].forEach(x => ev.push({ t: x, type: 'key' }));
  ev.push({ t: 31.3, type: 'filter' }, { t: 32.1, type: 'enter' }, { t: 32.2, type: 'expand_soft' });
  ev.push({ t: 34.8, type: 'keycap' }, { t: 35.2, type: 'expand_soft' });
  [35.4, 36.0, 36.6, 37.2].forEach((x, i) => ev.push({ t: x, type: 'node', i }));
  ev.push({ t: 37.6, type: 'sweep', d: 1.2 });
  ev.push({ t: 40.7, type: 'keycap', heavy: 1 }, { t: 41.0, type: 'peel' });
  for (let i = 0; i < 20; i++) ev.push({ t: lerp(42.6, 45.2, i / 19), type: 'key', soft: 1 });
  ev.push({ t: 46.8, type: 'pull' }, { t: 48.35, type: 'click' }, { t: 48.4, type: 'pin' }, { t: 48.6, type: 'toast' }, { t: 50.1, type: 'click' }, { t: 50.3, type: 'scroll' });
  ev.push({ t: 52.8, type: 'expand' }, { t: 53.0, type: 'land' }, { t: 53.6, type: 'sweep', d: 1.4 }, { t: 58.8, type: 'cta' });
  return ev.sort((a, b) => a.t - b.t);
}
