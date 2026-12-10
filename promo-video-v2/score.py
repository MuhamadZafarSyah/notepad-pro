"""score.py — original score for the Notepad Pro 2.0 film. Same palette and grammar as the v1.5 film (100 bpm, D major pentatonic, additive build).
Run: $LIB/.venv/bin/python score.py → out/score.wav
bowed D (name, 2.0) → lone detuned marimba + shaker (messy draft) → bowed resolve at the selection
→ additive ladder (marimba, sine pulse, vibraphone, glockenspiel) → Zen: one sustained voice → ladder + pad (always on top)
→ near-silence → bowed chord → D major 9 on the call to action.
"""
import os, sys, json
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.environ.get('LIB', '/root/lemo-opuscar'); sys.path.insert(0, LIB)
from core.audio import sampler as S
from core.audio.sfx import SR, noise, env_exp, t_
S.seed(20261210)
TL = json.load(open(os.path.join(HERE, 'timeline.json'))); DUR = TL['dur']; BEAT = TL['beat']; BAR = TL['bar']
N = int(DUR * SR) + SR
ev = []; extra = np.zeros((N, 2)); R = np.random.default_rng(5)
def put(x, t, g=1.0, pan=0.0):
    s = int(t * SR); e = min(N, s + len(x)); l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    extra[s:e, 0] += x[:e - s] * g * l * 1.414; extra[s:e, 1] += x[:e - s] * g * r * 1.414
# 0–6: bowed D swelling under the name; glock on the 2.0
for m, p in [(62, -.3), (69, .3), (78, 0)]:
    ev.append(dict(t=0.0, inst='vibraphone_bowed', pitch=m, dur=5.6, vel=.6, pan=p, gain=.8, attack=1.2, release=.6))
ev.append(dict(t=3.6, inst='glockenspiel', pitch=86, dur=1.0, vel=.5, pan=.1, gain=.6, release=1.2))
ev.append(dict(t=3.6, inst='marimba', pitch=50, dur=1.0, vel=.7, pan=0, gain=.8))
# 6–12: the messy draft — lone detuned marimba per bar, shaker densifying, rising tone
for k, (m, c) in enumerate([(62, -18), (57, 22), (64, -25)]):
    ev.append(dict(t=6.0 + k * BAR, inst='marimba', pitch=m + c / 100, dur=1.2, vel=.55, pan=R.uniform(-.7, .7), gain=.9))
def shaker(v):
    d = .07; x = sosfilt(butter(2, [5000, 12000], 'band', fs=SR, output='sos'), noise(d)) * env_exp(d, .018); return x / (np.abs(x).max() + 1e-9) * v
t = 8.4
while t < 11.95:
    step = BEAT / 2 if t < 9.6 else BEAT / 4 if t < 10.8 else BEAT / 8
    put(shaker(.09 + .08 * (t - 8.4) / 3.6), t, 1, R.uniform(-.8, .8)); t += step
tt = t_(2.4); put(np.sin(2 * np.pi * (55 + 25 * tt / 2.4) * tt) * (tt / 2.4) ** 2 * .07, 9.6)
# 12.0: the selection resolves it — bowed vibraphone
for m, p in [(62, -.3), (69, .3), (78, 0)]:
    ev.append(dict(t=12.0, inst='vibraphone_bowed', pitch=m, dur=2.6, vel=.65, pan=p, gain=.85, attack=.4, release=.8))
CH = [[62, 66, 69, 74], [59, 62, 66, 71], [55, 59, 62, 67], [57, 61, 64, 69]]; ROOT = [38, 35, 43, 33]; ARP = [0, 2, 1, 3, 2, 1, 3, 2]
def ladder(T0, T1, pulse_from, vib_from, glock_from, pad=False):
    b = 0; T = T0
    while T < T1 - .05:
        ch = CH[b % 4]
        for i in range(8):
            t0 = T + i * BEAT / 2
            if t0 >= T1 - .05: break
            ev.append(dict(t=t0, inst='marimba', pitch=ch[ARP[i]] + (12 if i in (3, 7) else 0), dur=.35, vel=.5 + .15 * (i % 2 == 0), pan=-.25, gain=.85))
        if T >= pulse_from:
            for i in range(4):
                tq = T + i * BEAT
                if tq >= T1 - .05: break
                f = 440 * 2 ** ((ROOT[b % 4] + 12 - 69) / 12); d = .5; x = t_(d)
                y = (np.sin(2 * np.pi * f * x) + .35 * np.sin(4 * np.pi * f * x) + .15 * np.sin(6 * np.pi * f * x)) * env_exp(d, .14) * (1 - np.exp(-x / .004))
                put(y * (.16 if i == 0 else .1), tq)
        if T >= vib_from:
            for i, m in enumerate([ch[3] + 12, ch[2] + 12]):
                if T + i * 2 * BEAT < T1 - .1: ev.append(dict(t=T + i * 2 * BEAT, inst='vibraphone', pitch=m, dur=1.0, vel=.45, pan=.35, gain=.8, release=.8))
        if T >= glock_from and T + 2.5 * BEAT < T1 - .1:
            ev.append(dict(t=T, inst='glockenspiel', pitch=ch[1] + 24, dur=.5, vel=.35, pan=.15, gain=.6, release=.9))
            ev.append(dict(t=T + 2.5 * BEAT, inst='glockenspiel', pitch=ch[3] + 12, dur=.5, vel=.3, pan=.15, gain=.55, release=.9))
        if pad:
            for m in (ch[0] - 12, ch[2]): ev.append(dict(t=T, inst='vibraphone_bowed', pitch=max(m, 57), dur=BAR, vel=.4, pan=0, gain=.5, attack=.3, release=.5))
        T += BAR; b += 1
ladder(14.4, 40.2, 24.0, 28.8, 34.2)
# Zen 40.2–46.8: one sustained voice
ev.append(dict(t=40.8, inst='vibraphone_bowed', pitch=69, dur=6.0, vel=.45, pan=0, gain=.7, attack=1.0, release=1.0))
ev.append(dict(t=43.2, inst='vibraphone_bowed', pitch=74, dur=3.6, vel=.33, pan=.2, gain=.5, attack=1.0, release=.8))
ladder(46.8, 52.4, 46.8, 46.8, 49.2, pad=True)
# end
for m, p in [(57, -.3), (62, 0), (66, .3), (76, .1)]:
    ev.append(dict(t=52.8, inst='vibraphone_bowed', pitch=m, dur=6.0, vel=.55, pan=p, gain=.75, attack=.8, release=.8))
for m, p in [(50, -.4), (57, -.2), (62, 0), (64, .2), (66, .3), (69, .4), (73, .1)]:
    ev.append(dict(t=58.8, inst='marimba', pitch=m, dur=2.5, vel=.8, pan=p, gain=.8))
    if m >= 57: ev.append(dict(t=58.8, inst='vibraphone', pitch=m, dur=4.5, vel=.6, pan=-p, gain=.7, release=1.5))
for m in (57, 62, 66, 69, 76): ev.append(dict(t=58.8, inst='vibraphone_bowed', pitch=m, dur=4.6, vel=.6, pan=0, gain=.6, attack=.05, release=.8))
ev.append(dict(t=58.8, inst='glockenspiel', pitch=86, dur=3.0, vel=.5, pan=.1, gain=.7, release=3.0))
f = 440 * 2 ** ((38 - 69) / 12); x = t_(4.0); put(np.sin(2 * np.pi * f * x) * env_exp(4.0, 1.3) * .22, 58.8)
mus = S.render(ev, dur=DUR + 1, master=False)
L = min(len(mus), N); out = np.zeros((N, 2)); out[:L] += mus[:L]; out += extra; out = out[:int(DUR * SR)]
tt = np.arange(len(out)) / SR; g = np.ones(len(out))
m = (tt >= 40.2) & (tt < 40.5); g[m] = 1 - (tt[m] - 40.2) / .3 * .7
m = (tt >= 52.2) & (tt < 52.4); g[m] = np.clip(1 - (tt[m] - 52.2) / .2, 0, 1)
g[(tt >= 52.4) & (tt < 52.8)] = 0
fo = tt > DUR - 1.2; g[fo] *= np.clip((DUR - tt[fo]) / 1.2, 0, 1)
out *= g[:, None]; out /= max(1e-9, np.abs(out).max()) / .8
os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
sf.write(os.path.join(HERE, 'out', 'score.wav'), out.astype(np.float32), SR)
open(os.path.join(HERE, 'out', 'score_credits.txt'), 'w').write('\n'.join(S.credits(['marimba', 'vibraphone', 'vibraphone_bowed', 'glockenspiel'])))
print('score.wav', out.shape, 'events', len(ev))
