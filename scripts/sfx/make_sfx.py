"""
Prepares the built-in sound effects from real recordings (scripts/sfx/source, all CC0 from
BigSoundBank.com by Joseph Sardin; see CREDITS.md).

  python3 scripts/sfx/make_sfx.py <out-dir>

For each sound: cut from just before the hit, keep up to a maximum length, drop the silent tail,
high-pass away rumble, fade the ends, and match loudness (the loudest 100 ms lands at the same level,
with the peak kept under -1 dBFS) so no effect jumps out of the mix. Output: 48 kHz mono WAVs.
"""
import os, sys, glob, subprocess, wave
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'source')

# name in the app: (source id, start s, max length s[, fade-out s])
RECIPE = {
    'shutter': ('2394', 0.065, 0.45),   # Nikon D70s: mirror up and down
    'film':    ('2544', 0.11, 0.80),    # Kodak Six-20 Brownie
    'flash':   ('3022', 0.38, 2.20),    # old camera: shutter, then the flash bulb
    'wind':    ('2817', 0.08, 0.85),    # Kodak Instamatic winder
    'burst':   ('2391', 0.05, 1.00),    # SLR, six shots
    'slide':   ('2966', 0.37, 1.95),    # slide projector, advanced by hand
    'tbell':   ('2844', 0.10, 2.50, 0.5),   # typewriter end-of-line bell
    'ding':    ('0479', 0.02, 3.20, 1.4),   # counter bell (rings long: fade it out)
    'bell':    ('0292', 0.03, 2.60, 1.2),   # small bell
    'page':    ('0164', 0.11, 0.55),    # book page
    'tear':    ('3241', 0.21, 0.96),    # torn sheet
    'whoosh':  ('1795', 0.06, 0.85),    # rope
    'swish':   ('1798', 0.10, 0.36),    # bamboo
    'drum':    ('2338', 0.085, 2.20),   # bass tom
    # cultivation and fantasy stories
    'gong':      ('1484', 0.09, 4.50, 2.0),    # a strong gong stroke, faded out as it rings
    'temple':    ('1110', 0.07, 4.50, 2.2),    # a struck singing bowl: the temple bell
    'unsheathe': ('0129', 0.00, 0.72),         # a blade sliding along metal
    'thunder':   ('3113', 0.95, 4.00, 0.6),    # one clap, no rain
    'chimes':    ('2687', 141.98, 3.60, 1.4),  # a few seconds of a long wind-chime take, starting from silence
    'pluck':     ('0725', 0.00, 1.60, 0.5),    # one plucked string
}
CLAPPER = '1011'   # the loudest of its seven claps is used
TYPING = '1065'    # single keystrokes are cut out of this take, plus the key and space recordings


def load(id_):
    f = glob.glob(os.path.join(SRC, f's{id_}-*.mp3'))[0]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def envelope(x, hop=240):
    n = len(x) // hop
    return np.sqrt(np.mean(x[:n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12), hop


def highpass(x, cutoff=40):
    pad = SR // 4
    xp = np.pad(x, pad)
    f = np.fft.rfftfreq(len(xp), 1 / SR)
    g = 1 / np.sqrt(1 + (cutoff / np.maximum(f, 1e-3)) ** 4)
    return np.fft.irfft(np.fft.rfft(xp) * g, n=len(xp))[pad:pad + len(x)]


def finish(x, tail_db=-52, target_db=-12.0, fade=0.06):
    x = highpass(x)
    env, hop = envelope(x)
    loud = np.nonzero(20 * np.log10(env / env.max()) > tail_db)[0]
    end = min(len(x), (loud[-1] + 2) * hop) if len(loud) else len(x)
    x = x[:end].copy()
    fi = int(0.002 * SR)
    x[:fi] *= np.linspace(0, 1, fi)
    fo = min(len(x) // 2, int(fade * SR))
    x[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    # loudness: loudest 100 ms window to target_db, peak no higher than -1 dBFS
    w = int(0.1 * SR)
    c = np.convolve(x ** 2, np.ones(w) / w, mode='valid') if len(x) > w else np.array([np.mean(x ** 2)])
    rms = np.sqrt(c.max())
    gain = min(10 ** (target_db / 20) / (rms + 1e-9), 10 ** (-1 / 20) / (np.abs(x).max() + 1e-9))
    return x * gain


def cut(x, start, length):
    a = int(start * SR)
    return x[a:a + int(length * SR)]


def onsets(x, rise_db=-24, reset_db=-36):
    env, hop = envelope(x)
    db = 20 * np.log10(env / env.max())
    out, below = [], True
    for i, d in enumerate(db):
        if below and d > rise_db:
            out.append(i * hop)
            below = False
        elif d < reset_db:
            below = True
    return out


def write(path, x):
    y = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(y.tobytes())


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'sfx-out'
    os.makedirs(out, exist_ok=True)
    for name, (id_, start, length, *rest) in RECIPE.items():
        write(os.path.join(out, f'{name}.wav'), finish(cut(load(id_), start, length), fade=rest[0] if rest else 0.06))

    # clapper: loudest clap of the take
    x = load(CLAPPER)
    best = max(onsets(x), key=lambda o: np.abs(x[o:o + int(0.05 * SR)]).max())
    write(os.path.join(out, 'clapper.wav'), finish(x[max(0, best - int(0.004 * SR)):best + int(0.45 * SR)]))

    # typing: the clearest single keystrokes (each well apart from the next), plus key and space
    x = load(TYPING)
    ons = onsets(x)
    keys = []
    for i, o in enumerate(ons):
        nxt = ons[i + 1] if i + 1 < len(ons) else len(x)
        if nxt - o < int(0.14 * SR):
            continue
        win = x[o:o + int(0.1 * SR)]
        pk = o + int(np.argmax(np.abs(win)))  # the moment the key lands
        seg = x[max(0, pk - int(0.006 * SR)):pk + int(0.12 * SR)]
        keys.append((np.abs(seg).max(), seg))
    keys = [s for _, s in sorted(keys, key=lambda k: -k[0])[:6]]
    for id_, start in (('2842', 0.19), ('2843', 0.12)):
        y = load(id_)
        a = int(start * SR)
        pk = a + int(np.argmax(np.abs(y[a:a + int(0.12 * SR)])))
        keys.append(y[max(0, pk - int(0.006 * SR)):pk + int(0.14 * SR)])
    for i, seg in enumerate(keys):
        write(os.path.join(out, f'key{i}.wav'), finish(seg, target_db=-14))
    # where each sound peaks (the app starts whooshes early by this much so the peak lands on the cut)
    for f in sorted(os.listdir(out)):
        with wave.open(os.path.join(out, f)) as w:
            y = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(float)
        env, hop = envelope(y, 480)
        print(f'{f[:-4]:8s} peak at {np.argmax(env) * hop / SR:.3f} s, length {len(y) / SR:.3f} s')
    print('ok', len(RECIPE) + 1 + len(keys))
