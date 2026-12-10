"""Indonesian voice-over with Kokoro (offline): python tts_id.py lines.json out_dir [voice] [speed]
Text segments in [en:...] are phonemized as English (product names); the rest with espeak-ng's Indonesian rules."""
import sys, json, os, re, numpy as np, soundfile as sf
LIB = os.environ.get('LIB', '/root/lemo-opuscar')
from kokoro_onnx import Kokoro
k = Kokoro(f'{LIB}/core/tts/kokoro-v1.0.onnx', f'{LIB}/core/tts/voices-v1.0.bin')
lines, out = json.load(open(sys.argv[1], encoding='utf-8')), sys.argv[2]
voice = sys.argv[3] if len(sys.argv) > 3 else 'em_alex'
speed = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
os.makedirs(out, exist_ok=True); dur = {}
def phon(text):
    parts = re.split(r'(\[en:[^\]]+\])', text); ph = []
    for p in parts:
        if not p.strip(): 
            if p: ph.append(' ')
            continue
        m = re.match(r'\[en:([^\]]+)\]', p)
        x = k.tokenizer.phonemize(m.group(1), 'en-us') if m else k.tokenizer.phonemize(p, 'id')
        ph.append((' ' if p[0].isspace() or (ph and not m) else '') + x.strip() + (' ' if p[-1].isspace() or m else ''))
    s = ''.join(x if x == ' ' else x for x in ph)
    return re.sub(r'\s+([.,?])', r'\1', re.sub(r'\s+', ' ', s)).strip()
for L in lines:
    ps = phon(L['text'])
    a, sr = k.create(ps, voice=L.get('voice', voice), speed=L.get('speed', speed), is_phonemes=True)
    nz = np.where(np.abs(a) > np.abs(a).max() * .02)[0]
    a = a[max(0, nz[0] - int(.03 * sr)): nz[-1] + int(.08 * sr)]
    sf.write(os.path.join(out, f"{L['id']}.wav"), a, sr); dur[L['id']] = round(len(a) / sr, 3)
    print(L['id'], dur[L['id']], '|', ps)
json.dump(dur, open(os.path.join(out, 'dur.json'), 'w'), indent=1)
