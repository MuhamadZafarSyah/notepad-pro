"""mix.py — foley + ambience + voice + ducking for the Notepad Pro 2.0 film → out/mix.wav
Disorder sounds are scattered (detuned, panned all over); Notepad Pro's sounds are one family (felt + glass, in D major, centred).
"""
import os, sys, json, numpy as np, soundfile as sf
from scipy.signal import resample_poly
from scipy.ndimage import uniform_filter1d
D = os.path.dirname(os.path.abspath(__file__))
LIB = os.environ.get('LIB', '/root/lemo-opuscar'); sys.path.insert(0, LIB)
from core.audio.sfx import SR, t_, env_exp, bp, lp, hp, noise, norm, brown, add, compress, limit

TL = json.load(open(os.path.join(D, 'timeline.json'))); DUR = TL['dur']
EV = json.load(open(os.path.join(D, 'events.json')))['ev']
rng = np.random.default_rng(1205)
N = int(DUR * SR)
fol = np.zeros((N, 2)); amb = np.zeros((N, 2)); vox = np.zeros((N, 2))
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
D_PENT = [74, 76, 78, 81, 83, 86, 88, 90, 93, 95]          # D major pentatonic, upper octaves

def sine(f, d, tau): return np.sin(2 * np.pi * f * t_(d)) * env_exp(d, tau)
def key(v=1.0, heavy=False):
    d = .07; p = 1 + rng.uniform(-.08, .08)
    x = bp(noise(d), 1400 * p, 5200 * p) * env_exp(d, .004) + sine(180 * p, d, .012) * (.9 if heavy else .45) + sine(820 * p, d, .006) * .25
    if heavy: x = x + lp(noise(d), 500) * env_exp(d, .02) * .6
    return norm(x) * v
def glass(f, v=1.0, d=.5, bright=1.0):
    x = sine(f, d, d * .35) + sine(2 * f, d, d * .18) * .35 * bright + sine(2.76 * f, d, d * .1) * .22 * bright + hp(noise(d), 5000) * env_exp(d, .002) * .3
    return norm(x) * v
def felt(v=1.0, f=320):
    d = .09; return norm(sine(f, d, .018) + lp(noise(d), 1400) * env_exp(d, .006) * .7 + sine(f * 2.01, d, .01) * .3) * v
def whoosh(d=.3, lo=500, hi=4000, v=1.0):
    n = noise(d); out = np.zeros_like(n); L = len(n); step = 480
    for i in range(0, L, step):
        u = i / L; f = lo * (hi / lo) ** u; w = min(step, L - i)
        out[i:i + w] = bp(n[max(0, i - 1500):i + w], f * .75, min(f * 1.3, SR / 2 - 100))[-w:]
    return norm(out * np.sin(np.pi * t_(d) / d) ** 1.5) * v
def plop(v=1.0, f0=320):
    d = .08; tt = t_(d); f = f0 * (1 - .5 * tt / d)
    return norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(d, .02) + bp(noise(d), 2000, 6000) * env_exp(d, .003) * .4) * v
def pop(v=1.0, f=900):
    d = .12; tt = t_(d); fr = f * (1 + .6 * np.exp(-tt / .01)); return norm(np.sin(2 * np.pi * np.cumsum(fr) / SR) * env_exp(d, .03)) * v
def buzz(v=1.0):
    d = .4; tt = t_(d); x = np.sign(np.sin(2 * np.pi * 110 * tt)) + np.sign(np.sin(2 * np.pi * 116.5 * tt)); return norm(lp(x, 900) * env_exp(d, .16)) * v
def thump(v=1.0, f=60, d=.4):
    tt = t_(d); return norm(np.sin(2 * np.pi * f * tt * (1 - .25 * tt)) * env_exp(d, .09) + lp(noise(d), 260) * env_exp(d, .02) * .6) * v
def doom(v=1.0):
    d = 2.4; tt = t_(d); f = 40 + 16 * np.exp(-tt / .35)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(d, .55) + lp(noise(d), 700) * env_exp(d, .012) * .9 + sine(147, d, .05) * .5 + sine(98, d, .12) * .4
    return norm(x) * v
def shimmer(d=1.6, v=1.0):
    x = whoosh(d, 3000, 9500, 1) * .7
    for m, a in [(93, .25), (98, .18), (105, .12)]: x += np.sin(2 * np.pi * hz(m) * t_(d)) * np.sin(np.pi * t_(d) / d) ** 2 * a
    return norm(x) * v
def grains(d=1.0, v=1.0):
    out = np.zeros(int(d * SR)); t = 0.0
    while t < d - .01:
        c = bp(noise(.006), 2500, 9000) * env_exp(.006, .001) * rng.uniform(.4, 1); s = int(t * SR); out[s:s + len(c)] += c[:len(out) - s]; t += .045 * (1 - .8 * t / d) + rng.uniform(0, .01)
    return norm(out) * v
def crt_off(v=1.0):
    d = .5; tt = t_(d); f = 900 * np.exp(-tt / .12) + 120
    return norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(d, .15) * .5 + whoosh(d, 3000, 300, 1) * .6) * v
def click(v=1.0):
    d = .03; return norm(bp(noise(d), 1500, 3200) * env_exp(d, .0025) + sine(2100, d, .004) * .6) * v

# ── ambience
tt = np.arange(N) / SR
def ramp(a, b, fi=.3, fo=.3):
    e = np.zeros(N); s, e2 = int(a * SR), int(b * SR); e[s:e2] = 1
    k = int(fi * SR); e[s:s + k] *= np.linspace(0, 1, k); k = min(int(fo * SR), e2 - s); e[e2 - k:e2] *= np.linspace(1, 0, k)
    return e
room = lp(brown(DUR), 220)[:N] * .010
fan = bp(noise(DUR), 280, 1600)[:N] * .03
fanE = np.clip((tt - 8.0) / 4.0, 0, 1) ** 1.6 * (tt < 12.05)
coil = np.sin(2 * np.pi * (6800 + 30 * np.sin(2 * np.pi * .7 * tt)) * tt) * .003 * np.clip((tt - 9.6) / 2.4, 0, 1) ** 2 * (tt < 12.05)
air = lp(noise(DUR), 700)[:N] * .003
mono = room * ramp(0, DUR, .4, 1.0) + (fan * .6 + coil) * fanE + air * ramp(12.0, 52.4, .3, .3) * (1 - .7 * ramp(40.5, 46.8, .4, .3))
amb[:, 0] += mono; amb[:, 1] += np.roll(mono, 37)

# ── events
for e in EV:
    t, ty = e['t'], e['type']
    if ty == 'key': add(fol, key(), t, .09 if e.get('soft') else .13, -.1)
    elif ty == 'keycap': add(fol, key(heavy=True), t, .26 if e.get('heavy') else .22); add(fol, key(), t + .03, .12)
    elif ty == 'fly_in': add(fol, whoosh(.6, 400, 4000), t, .12, .5)
    elif ty == 'refuse': add(fol, thump(1, 95, .25), t, .3); add(fol, buzz(), t + .02, .2)
    elif ty == 'tab':
        f = hz(rng.choice(D_PENT[:6])) * 2 ** (rng.uniform(-.5, .5) / 12)              # scattered: random cents
        add(fol, pop(1, f), t, .025 + .02 * (t > 11), e['pan'] * .9)
    elif ty == 'stray': add(fol, plop(1, rng.uniform(250, 420)), t, .05, e['pan'] * .9)
    elif ty == 'collapse': add(fol, crt_off(), t, .25)
    elif ty == 'collapse_small': add(fol, crt_off(), t, .12)
    elif ty == 'turn': add(fol, doom(), t, .8); add(fol, glass(hz(74), 1, 1.2, .6), t, .12)
    elif ty == 'sweep': add(fol, shimmer(e.get('d', 1.3) + .4), t - .4, .1)
    elif ty == 'sub_in': add(fol, felt(1, 294), t, .1)
    elif ty == 'expand': add(fol, whoosh(.35, 300, 3500), t - .12, .12); add(fol, felt(1, 294), t, .1)
    elif ty == 'drop': add(fol, thump(1, 110, .2), t, .16 * e.get('w', 1)); add(fol, glass(hz(81), 1, .3, .6), t, .05)
    elif ty == 'play': add(fol, click(), t, .1)
    elif ty == 'scroll': add(fol, whoosh(.5, 600, 2500), t, .05)
    elif ty == 'menu': add(fol, pop(1, hz(86)), t, .12)
    elif ty == 'menu_move': add(fol, click(), t, .08)
    elif ty == 'enter': add(fol, key(heavy=True), t, .18)
    elif ty == 'row': add(fol, felt(1, hz([62, 66, 69][e['i']])), t, .08)
    elif ty == 'check': add(fol, felt(1, 420), t, .12); add(fol, glass(hz([86, 90, 93][e.get('i', 2)]), 1, .3), t, .06)
    elif ty == 'cell': add(fol, glass(hz(D_PENT[e['k'] % 6]), 1, .15, .5), t, .03)
    elif ty == 'drop_overlay': add(fol, whoosh(.3, 800, 3000), t, .05)
    elif ty == 'filedrop': add(fol, thump(1, 90, .25), t, .14); add(fol, plop(1, 300), t, .05)
    elif ty == 'dive': add(fol, whoosh(.5, 200, 7000), t, .16)
    elif ty == 'chip': add(fol, glass(hz(D_PENT[e['k'] % len(D_PENT)]), 1, .2, .6), t, .035, .45)
    elif ty == 'num': add(fol, thump(1, 70, .4), t, .22); add(fol, grains(.5), t + .02, .07)
    elif ty == 'lock': add(fol, felt(1, 330 + 40 * e['i']), t, .14)
    elif ty == 'whip': add(fol, whoosh(.6, 7000, 300), t - .05, .16)
    elif ty == 'land':
        m = D_PENT[(e.get('k', 2) + 2 * e.get('g', 1)) % len(D_PENT)]
        add(fol, glass(hz(m), 1, .18, .6), t, .045, -.4)
    elif ty == 'pin': add(fol, felt(1, 440), t, .12); add(fol, glass(hz(93), 1, .3), t, .05)
    elif ty == 'filter': add(fol, whoosh(.25, 2000, 600), t, .05)
    elif ty == 'pull': add(fol, whoosh(.6, 300, 2500), t, .05)
    elif ty == 'dialog': add(fol, pop(1, hz(81)), t, .1); add(fol, whoosh(.2, 1000, 4000), t - .05, .04)
    elif ty == 'click': add(fol, click(), t, .1)
    elif ty == 'copied': add(fol, glass(hz(90), 1, .3), t, .07)
    elif ty == 'link_fly': add(fol, whoosh(.9, 400, 6000), t, .14)
    elif ty == 'link_land': add(fol, felt(1, 294), t, .14); add(fol, glass(hz(86), 1, .5), t, .08); add(fol, click(), t + .08, .1)
    elif ty == 'retract': add(fol, felt(1, 260), t, .07)
    elif ty == 'toast': add(fol, pop(1, hz(78)), t, .08)
    elif ty == 'cta': add(fol, felt(1, 294), t, .16)
    elif ty == 'squig':
        f = hz(rng.choice(D_PENT[:6])) * 2 ** (rng.uniform(-.6, .6) / 12); add(fol, pop(1, f), t, .05, e['pan']); add(fol, buzz(), t, .025, e['pan'])
    elif ty == 'drag': add(fol, whoosh(1.3, 600, 2600), t, .04)
    elif ty == 'panel': add(fol, whoosh(.3, 400, 3500), t - .1, .1); add(fol, pop(1, hz(81)), t + .05, .1)
    elif ty == 'stream': add(fol, grains(e.get('d', 1.0)), t, .07, .3)
    elif ty == 'replace': add(fol, felt(1, 294), t, .15); add(fol, glass(hz(86), 1, .5), t, .08)
    elif ty == 'hidden': add(fol, felt(1, 360), t, .14); add(fol, glass(hz(90), 1, .4), t + .02, .07)
    elif ty == 'push': add(fol, whoosh(.7, 300, 2500), t, .06)
    elif ty == 'node': add(fol, glass(hz(D_PENT[[0, 2, 4, 5][e['i']]]), 1, .3, .6), t, .07, -.3 + .2 * e['i'])
    elif ty == 'peel': add(fol, whoosh(.7, 4000, 250), t, .14); add(fol, thump(1, 70, .3), t + .1, .1)
    elif ty == 'expand_soft': add(fol, whoosh(.3, 300, 3000), t - .1, .06)

# ── voice
lines = json.load(open(os.path.join(D, 'lines.json'))); vo_int = []
for L in lines:
    t0 = TL['vo'][L['id']]
    y, sr = sf.read(os.path.join(D, 'vo', L['id'] + '.wav'))
    if y.ndim > 1: y = y.mean(1)
    y = resample_poly(y, SR, sr); y = compress(y / (np.abs(y).max() + 1e-9) * .9, .3, 3.0)
    add(vox, y, t0, .6); vo_int.append((t0, t0 + len(y) / SR))

# ── score + ducking
mus = np.zeros((N, 2)); m, msr = sf.read(os.path.join(D, 'out', 'score.wav'), always_2d=True)
if msr != SR: m = resample_poly(m, SR, msr, axis=0)
mus[:min(N, len(m))] = m[:N]
duck = np.ones(N); duckF = np.ones(N)
for a, b in vo_int:
    s, e = int((a - .08) * SR), int((b + .12) * SR); duck[s:e] = 10 ** (-8 / 20); duckF[s:e] = 10 ** (-4 / 20)
duck = uniform_filter1d(duck, int(.12 * SR)); duckF = uniform_filter1d(duckF, int(.12 * SR))
mix = mus * 1.25 * duck[:, None] + fol * duckF[:, None] + amb + vox
s2, e2 = int(52.4 * SR), int(52.8 * SR); mix[s2:e2] = 0; mix[s2:e2, 0] += room[s2:e2] * .1; mix[s2:e2, 1] += room[s2:e2] * .1
f = int(.8 * SR); mix[-f:] *= np.linspace(1, 0, f)[:, None]
for c in range(2): mix[:, c] = limit(mix[:, c], .95)
sf.write(os.path.join(D, 'out', 'mix.wav'), mix.astype(np.float32), SR)
# RMS check: voice vs music in voice regions
vr = np.zeros(N, bool)
for a, b in vo_int: vr[int(a * SR):int(b * SR)] = True
rms = lambda x: 20 * np.log10(np.sqrt(np.mean(x[vr] ** 2)) + 1e-12)
print('mix.wav peak %.3f  voice %.1f dB  music %.1f dB  foley %.1f dB' % (np.abs(mix).max(), rms(vox), rms(mus * 1.25 * duck[:, None]), rms(fol * duckF[:, None])))
