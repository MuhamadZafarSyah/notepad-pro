import { renderFilm, setup, subs, buildEvents, texts, DUR } from './film.js';
const cv = document.getElementById('c'), g = cv.getContext('2d');
await Promise.all([400, 500, 600, 650, 700].flatMap(w => [`${w} 40px Inter`, `${w} 40px InterTight`, `${w} 40px JBMono`]).map(f => document.fonts.load(f)));
const get = async (u, d) => { try { const r = await fetch(u); return r.ok ? await r.json() : d; } catch { return d; } };
const man = await get('cap2/manifest.json', {});
const IMG = {};
const loads = [];
for (const [k, v] of Object.entries(man)) {
  if (!Array.isArray(v) || !v.length || !v[0].f) continue;
  IMG[k] = v.map(fr => { const im = new Image(); im.src = `cap2/${k}/${fr.f}`; loads.push(im.decode().catch(() => {})); return im; });
}
await Promise.all(loads);
setup(await get('timeline.json', null), await get('lines.json', []), await get('vo/dur.json', {}), man, IMG);
window.DUR = DUR;
window.EV = buildEvents();
window.SUBS = subs();
window.TEXTS = texts;
const Q = new URLSearchParams(location.search);
window.render = t => renderFilm(g, t, { nosub: Q.has('nosub') });
window.READY = true;
