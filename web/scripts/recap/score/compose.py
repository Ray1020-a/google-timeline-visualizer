"""Soundtracks for recaps of 30 to 90 seconds, following YC815/real-sample-score: recorded samples only
(no oscillators or noise), an emotion curve first, and no trailer risers.

  python scan.py map.json
  python compose.py map.json <freesound-mp3-dir> <out-dir> [track or track-seconds ...]

Each piece is written once, as its 30 second form. Longer films return to its middle section, with the
melody handed to another instrument each time and the level still climbing to the same arrival.
"""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np, soundfile as sf, pyloudnorm as pyln
from scipy import signal
from scipy.ndimage import maximum_filter1d, uniform_filter1d

SR, LENGTHS = 48000, (30, 45, 60, 75, 90)
DUR, N = 30.0, SR * 30
GO, TAIL = 2.5, 5.4                         # title card gives way to the statistics; places list
LIST = DUR - TAIL                           # in the written form's own time; see Song
# The bars worth returning to: they end on a chord that leads back to where they start.
MIDDLE = dict(morning=(2, 8), nightdrive=(1, 7), postcard=(0, 8), arcade=(1, 8), horizon=(0, 6))
OTHER = dict(piano="flute", flute="piano", clar="flutest", flutest="clar", guitar="flute", horn="strings")
AIR = "/Library/Audio/Impulse Responses/Apple/"
MAP, FSDIR = {}, Path(".")

def flt(x, kind, fc, o=2): return signal.sosfilt(signal.butter(o, fc, kind, fs=SR, output="sos"), x, axis=0)
def nrm(x, p=1.0): return x * (p / (np.abs(x).max() + 1e-9))
def load(f, s=0, e=None):
    x, sr = sf.read(f, start=s, stop=e, always_2d=True, dtype="float32"); x = x.mean(1)
    return signal.resample_poly(x, 160, 147) if sr == 44100 else x if sr == SR else signal.resample_poly(x, SR, sr)
def lead(x, db=-34):
    i = int(np.argmax(np.abs(x) > np.abs(x).max() * 10 ** (db / 20))); return x[max(0, i - 48):]

class Song:
    def __init__(s, name, bars, beats, seed):
        global LIST
        lo, hi = MIDDLE[name]; room = DUR - TAIL - GO; natural = (30 - TAIL - GO) / bars
        # Whole returns first, then the end of the section, keeping the tempo as close as possible to the original.
        options = [e for e in range(0, 60) if e == 0 or e % (hi - lo) != 1]
        extra = min(options, key=lambda e: abs(np.log(room / (bars + e) / natural)))
        whole, part = divmod(extra, hi - lo)
        s.form = [(b, 0) for b in range(hi)] + ([(b, 1) for b in range(hi - part, hi)] if part else [])
        for k in range(whole): s.form += [(b, k + 1 + bool(part)) for b in range(lo, hi)]
        s.form += [(b, 0) for b in range(hi, bars)]; s.passes = whole + bool(part)
        s.name, s.bar, s.beat = name, room / (bars + extra), room / (bars + extra) / beats
        s.tempo, LIST = s.bar / natural, GO + bars * s.bar
        s.bus = {k: np.zeros((N, 2)) for k in ("low", "keys", "lead", "pad", "perc")}
        s.rng, s.cache, s.used, s.offs, s.shifts, s.last, s.rises = np.random.default_rng(seed), {}, set(), [], [], {}, []
    def t(s, bar, beat=0.0): return GO + bar * s.bar + beat * s.beat
    def spread(s, t):
        """Every moment in the film at which something written at time t is played: (time, pass, level)."""
        if t < GO - .03: return [(t, 0, 1.)]
        if t >= LIST - 1e-6: return [(t - LIST + DUR - TAIL, 0, 1.)]
        b = int((t - GO) / s.bar + 1e-6); off = t - GO - b * s.bar; n = len(s.form)
        return [(GO + i * s.bar + off, p, 1. if not s.passes else .82 + .16 * i / n) for i, (src, p) in enumerate(s.form) if src == b]
    def put(s, bus, x, t, g, pan):
        i = int(t * SR)
        if i < 0: x, i = x[-i:], 0
        x = x[:N - i]; a = (pan + 1) * np.pi / 4
        s.bus[bus][i:i + len(x)] += np.stack([x * np.cos(a), x * np.sin(a)], 1) * g * 1.414
    def human(s, exact):
        o = 0.0 if exact else float(np.clip(s.rng.normal(0, .009), -.02, .02)); s.offs += [] if exact else [o]; return o
    def early(s, x, exact):
        # A cue is heard when the sound has risen, not where its file begins, so start it that much sooner.
        if not exact: return 0.0
        e = uniform_filter1d(x[:int(.25 * SR)] ** 2, 96); d = int(np.argmax(e > e.max() * .25)) / SR; s.rises.append(d); return min(d, .05)
    def note(s, inst, m, t, dur, g=.5, bus="keys", pan=0., att=.002, rel=.12, exact=False, bright=None, tune=False):
        for at, p, lift in s.spread(t):
            swap = tune and p % 2 == 1 and OTHER.get(inst) in MAP
            s.sound(OTHER[inst] if swap else inst, m, at, dur, g * lift * (.85 if swap else 1), bus, pan, max(att, .05) if swap and OTHER[inst] in ("flute", "strings") else att, rel, exact, bright)
    def sound(s, inst, m, t, dur, g, bus, pan, att, rel, exact, bright):
        es = MAP[inst]; near = sorted(es, key=lambda e: abs(e["midi"] - m) + (0 if e["dur"] > dur * .7 else 1.5))
        d0 = abs(near[0]["midi"] - m); pool = [e for e in near[:6] if abs(e["midi"] - m) < d0 + 1.2][:3]
        k = s.last.get(inst, -1) + 1; s.last[inst] = k; e = pool[k % len(pool)]; key = e["file"], e["start"]
        if key not in s.cache: s.cache[key] = nrm(lead(load(e["file"], e["start"], None if e["end"] < 0 else e["end"])))
        st = m - e["midi"]; s.shifts.append((inst, m, st)); r = 2 ** (st / 12); src = s.cache[key]
        n = min(int((dur + rel) * SR), int(len(src) / r) - 2); x = np.interp(np.arange(n) * r, np.arange(len(src)), src)
        na, nr = max(2, int(att * SR)), min(int(rel * SR), n - 2); x[:na] *= np.linspace(0, 1, na); x[-nr:] *= np.linspace(1, 0, nr) ** 1.6
        if bright: x = flt(x, "lowpass", bright)
        s.used.add(inst); s.put(bus, x, max(0, t + s.human(exact) - s.early(x, exact)), g * (1 + s.rng.uniform(-.12, .12)), pan)
    def hit(s, i, t, g=.5, *a, **k):
        for at, _, lift in s.spread(t): s.strike(i, at, g * lift, *a, **k)
    def strike(s, i, t, g=.5, pan=0., rate=1., cut=1.2, hp=None, lp=None, exact=False, at=None, bus="perc"):
        key = i, at
        if key not in s.cache:
            x = load(str(FSDIR / f"{i}.mp3"))
            if at is not None: x = x[int(at * SR):]
            s.cache[key] = nrm(lead(x[:int(4 * SR)], -26))
        x = s.cache[key]; r = rate * (1 + s.rng.uniform(-.025, .025)); n = min(int(cut * SR), int(len(x) / r) - 2); x = np.interp(np.arange(n) * r, np.arange(len(x)), x)
        f = min(n // 3, int(.12 * SR)); x[-f:] *= np.linspace(1, 0, f) ** 1.5
        if hp: x = flt(x, "highpass", hp)
        if lp: x = flt(x, "lowpass", lp)
        s.used.add(f"freesound {i}"); s.put("perc", x, max(0, t + s.human(exact) - s.early(x, exact)), g * (1 + s.rng.uniform(-.15, .15)), pan)
    def bed(s, i, t0, t1, g, hp=300, lp=6000):
        t1 += DUR - 30
        x = load(str(FSDIR / f"{i}.mp3")); n = int((t1 - t0) * SR); x = np.tile(x, n // len(x) + 1)[:n]; x = nrm(flt(flt(x, "highpass", hp), "lowpass", lp)); f = int(1.2 * SR)
        x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f); s.used.add(f"freesound {i}"); s.put("perc", x, t0, g, 0.)
    def chord(s, inst, ms, t, dur, g, **k):
        for j, m in enumerate(ms): s.note(inst, m, t + j * k.get("roll", 0), dur, g / len(ms) ** .5, **{a: b for a, b in k.items() if a not in ("roll", "pan")}, pan=(j / max(1, len(ms) - 1) - .5) * k.get("pan", .5))
    def line(s, inst, seq, bar, g, tr=0, **k):
        for beat, m, d in seq: s.note(inst, m + tr, s.t(bar, beat), d * s.beat, g, tune=True, **k)

def mix(s, ir, wet, levels, out):
    x, sr = sf.read(AIR + ir, always_2d=True); x = signal.resample_poly(x, SR, sr, axis=0) if sr != SR else x
    x = np.repeat(x, 2, 1) if x.shape[1] == 1 else x[:, :2]; x = flt(x, "highpass", 180); x /= np.sqrt((x ** 2).sum(0).max())
    dry = np.zeros((N, 2)); send = np.zeros((N, 2))
    for k, b in s.bus.items():
        b = b * levels.get(k, 1); b = flt(b, "highpass", 32 if k == "low" else 90); dry += b; send += b * {"low": .06, "perc": .45, "pad": .9, "keys": .7, "lead": 1}[k]
    m = dry + wet * np.stack([signal.fftconvolve(send[:, c], x[:, c])[:N] for c in (0, 1)], 1)
    meter = pyln.Meter(SR); ceil = 10 ** (-2.2 / 20)
    e = np.ones(N); a = int((DUR - 1.4) * SR); e[a:] = 10 ** (-np.linspace(0, 36, N - a) / 20); f = int(.05 * SR); e[-f:] *= np.linspace(1, 0, f)
    for _ in range(6):
        m = m * 10 ** ((-14 - meter.integrated_loudness(m * e[:, None])) / 20); pk = maximum_filter1d(np.abs(m).max(1), 289); m = m * uniform_filter1d(np.minimum(1, ceil / (pk + 1e-9)), 289)[:, None]
    m = m * e[:, None]; sf.write(out, m, SR, subtype="PCM_24"); return m

def ramp(a, b, u): return a + (b - a) * u

# ---- 1. 晨光: curiosity, then open road. Mixolydian warmth; density and register do the lifting.
def morning():
    s = Song("morning", 10, 4, 11)
    C = [(43, [59, 62, 67]), (43, [60, 64, 67]), (43, [59, 62, 69]), (41, [60, 65, 69]), (40, [59, 64, 67]), (36, [60, 64, 67]), (45, [60, 64, 69]), (41, [60, 65, 69]), (36, [60, 63, 67]), (38, [60, 62, 67])]
    for k, m in enumerate([67, 74, 71, 67, 62]): s.note("guitar", m, .25 + k * .45, 1.8, .42, pan=-.2)
    pat = [0, 2, 1, 2, 3, 2, 1, 2]
    for b, (lo, v) in enumerate(C):
        ar = [v[0] - 12 if v[0] > 57 else v[0]] + v; u = b / 9
        for i in range(8):
            if b < 2 and i in (3, 7): continue
            s.note("guitar", ar[pat[i]], s.t(b, i / 2), .7, ramp(.34, .46, u) * (1.15 if i % 4 == 0 else 1), pan=-.28)
        s.note("ubass", lo if lo >= 36 else lo + 12, s.t(b), s.beat * (3.6 if b < 4 else 1.4), .55, "low")
        if b >= 4: s.note("ubass", lo + 7, s.t(b, 2.5), s.beat * 1.2, .42, "low")
        if b >= 2:
            for i in range(8): s.hit(734471, s.t(b, i / 2), (.16 if i % 2 else .1) * ramp(.8, 1.3, u), .35, cut=.25, hp=2500)
        if b >= 4:
            s.hit(642476, s.t(b), .5); s.hit(642476, s.t(b, 2.5), .34); s.hit([85699, 85700, 177851][b % 3], s.t(b, 1), .26, -.2, cut=.4); s.hit([85700, 177851, 85699][b % 3], s.t(b, 3), .3, .2, cut=.4)
        if b >= 6: s.chord("strings", [v[0], v[2]], s.t(b), s.bar * 1.02, .16, bus="pad", att=.25, rel=.4)
    mo = [(0, 74, 1), (1, 71, .5), (1.5, 72, 1), (2.5, 74, 1.4)]
    s.line("piano", mo, 2, .4, pan=.2); s.line("piano", [(0, 72, 1), (1, 69, .5), (1.5, 71, 1), (2.5, 72, 1.4)], 3, .4, pan=.2)
    s.line("piano", [(.5, 76, .5), (1, 74, .5), (1.5, 71, 1), (2.5, 67, 1.4)], 5, .44, pan=.2); s.line("piano", [(0, 76, 1), (1, 72, .5), (1.5, 74, 1), (2.5, 76, 1.4)], 6, .46, pan=.2)
    s.line("piano", [(0, 77, 1), (1, 76, .5), (1.5, 72, 1), (2.5, 69, 1.4)], 7, .46, pan=.2); s.line("flute", [(0, 75, 2), (2, 74, 1), (3, 72, 1)], 8, .26, bus="lead", att=.08, rel=.3); s.line("flute", [(0, 74, 1.5), (2, 79, 1.9)], 9, .28, bus="lead", att=.06, rel=.3)
    t = LIST; s.hit(642476, t, .8, exact=True); s.hit(381854, t, .3, exact=True, cut=.6); s.note("ubass", 43, t, 4.5, .7, "low", rel=.8, exact=True)
    s.chord("guitar", [55, 59, 62, 67, 71, 74], t, 5.3, .95, roll=.014, exact=True); s.chord("strings", [55, 62, 67, 71], t, 5.35, .56, bus="pad", att=.06, rel=.5); s.chord("piano", [67, 74, 79, 83], t, 5.3, .75, exact=True)
    for i, (b, m) in enumerate([(1, 81), (1.5, 79), (2.5, 74), (4, 76), (5, 74), (6, 71)]): s.note("piano", m, t + b * s.beat, 2.2, ramp(.46, .26, i / 5), pan=.15)
    for i in range(1, 8): s.note("guitar", [55, 62, 67, 71, 69, 67, 62][i - 1], t + i * s.beat / 1.0, 1.6, ramp(.4, .2, i / 7), pan=-.25)
    return s, "03 Small Spaces/02 Halls/1.6s_Short Vocal Hall.SDIR", .16, dict(keys=1, low=.95, perc=1, pad=.9, lead=.9)

# ---- 2. 夜行: cool and unhurried. Dorian over a pedal, then a shift up a third for the arrival.
def nightdrive():
    s = Song("nightdrive", 9, 4, 23)
    C = [(38, [53, 57, 60, 64]), (38, [53, 57, 60, 64]), (38, [55, 59, 62, 65]), (38, [55, 59, 62, 65]), (34, [53, 57, 62, 65]), (36, [52, 55, 60, 64]), (38, [53, 57, 60, 64]), (43, [53, 59, 62, 65]), (39, [55, 58, 62, 65])]
    s.bed(817158, 0, 23.6, .085); s.chord("epiano", [53, 57, 60, 64], .1, 2.2, .75, roll=.05)
    for b, (lo, v) in enumerate(C):
        u = b / 8; s.chord("epiano", v, s.t(b), s.bar * .55, .62, roll=.01); s.chord("epiano", v[1:], s.t(b, 2.5), s.beat * 1.1, .42)
        for bt, iv, d in [(0, 0, .9), (1.5, 0, .4), (2, 7, .45), (3, 10 if b % 2 else 12, .4), (3.5, 7, .4)] if b >= 1 else [(0, 0, 3)]:
            s.note("ebass", lo + iv, s.t(b, bt), s.beat * d, .62 if bt == 0 else .46, "low", rel=.05)
        if b >= 1:
            s.hit(345636, s.t(b), .62, lp=1800, cut=.6); s.hit(345636, s.t(b, 2.5), .4, lp=1800, cut=.5)
        if b >= 2: s.hit(125022, s.t(b, 1), .32, cut=.5); s.hit(125022, s.t(b, 3), .36, cut=.5)
        if b >= 3:
            for i in range(16 if b >= 5 else 8):
                q = i / (4 if b >= 5 else 2); s.hit([698136, 160678][i % 2], s.t(b, q + (.06 if i % 2 else 0)), .1 if i % 4 else .16, .4 - .1 * (i % 3), cut=.12, hp=1800)
        if b >= 5: s.chord("strings", [v[0], v[3]], s.t(b), s.bar * 1.02, ramp(.12, .24, u), bus="pad", att=.4, rel=.5, bright=2600)
    for b, seq in {2: [(1, 74, .5), (1.5, 72, .5), (2, 69, 1.5)], 3: [(1, 74, .5), (1.5, 77, .5), (2, 74, 1.5)], 4: [(.5, 77, .5), (1, 74, .5), (1.5, 72, .5), (2, 74, 1.5)], 6: [(0, 76, .5), (.5, 77, .5), (1.5, 74, .5), (2, 72, .5), (2.5, 69, 1.2)], 7: [(.5, 71, .5), (1, 74, .5), (1.5, 77, .5), (2, 79, 1.8)], 8: [(0, 79, 1.5), (1.5, 77, .5), (2, 74, .9), (3, 77, .9)]}.items():
        s.line("guitar", seq, b, .42, pan=-.3, rel=.3)
    t = LIST; s.hit(345636, t, .9, lp=2500, exact=True); s.hit(125022, t, .3, exact=True, cut=.7); s.note("ebass", 41, t, 3.2, .8, "low", rel=.6, exact=True); s.chord("epiano", [57, 60, 64, 67], t, 4.5, .95, exact=True); s.chord("strings", [53, 60, 67, 69], t, 5.2, .5, bus="pad", att=.08, rel=.5)
    for i, (b, m) in enumerate([(0, 81), (1.5, 79), (2, 76), (3, 72), (4.5, 74), (5, 72), (6, 67)]): s.note("guitar", m, t + b * s.beat, 1.9, ramp(.62, .28, i / 6), pan=-.2, rel=.4, exact=i == 0)
    s.chord("epiano", [57, 60, 62, 67], t + 4 * s.beat, 2.6, .55); s.note("ebass", 41, t + 4 * s.beat, 2.6, .5, "low", rel=.5)
    for i in range(1, 7): s.hit([698136, 160678][i % 2], t + i * s.beat, .12, .3, cut=.12, hp=1800)
    return s, "01 Large Spaces/03 Plate Reverbs/2.6s_Vocal Plate.SDIR", .13, dict(low=1, keys=1, perc=1, pad=.9)

# ---- 3. 明信片: a small waltz, fond and slightly wistful; a borrowed iv is the lump in the throat.
def postcard():
    s = Song("postcard", 12, 3, 37)
    C = [(38, [57, 62, 66]), (45, [57, 61, 64]), (47, [59, 62, 66]), (43, [59, 62, 67]), (38, [57, 62, 66]), (42, [57, 61, 66]), (43, [59, 62, 67]), (45, [57, 61, 64, 67]), (47, [59, 62, 66]), (40, [59, 62, 67]), (43, [58, 62, 67]), (45, [57, 62, 64])]
    s.bed(652624, 0, 30, .02, 700, 7000); s.hit(448474, .05, .3, cut=1.0, exact=True)
    for i, m in enumerate([78, 76, 74]): s.note("piano", m, .4 + i * .62, 1.8, .4)
    for b, (lo, v) in enumerate(C):
        u = b / 11; s.note("piano", lo, s.t(b), s.bar * .95, ramp(.44, .56, u), "low", rel=.3)
        for q in (1, 2): s.chord("piano", v[-3:], s.t(b, q), s.beat * .85, ramp(.42, .5, u), roll=.008)
        if b >= 4: s.chord("strings", [v[0], v[-1]], s.t(b), s.bar * 1.03, ramp(.16, .36, (b - 4) / 7), bus="pad", att=.22, rel=.45)
        if b >= 8: s.note("strings", lo, s.t(b), s.bar, .22, "pad", att=.2, rel=.4)
        if b >= 6: s.hit(734471, s.t(b, 1), .09, .3, cut=.25, hp=2500); s.hit(734471, s.t(b, 2), .11, .3, cut=.25, hp=2500)
    pn = {0: [(0, 78, 2), (2, 76, 1)], 1: [(0, 73, 1.5), (1.5, 74, .5), (2, 76, 1)], 2: [(0, 74, 2), (2, 71, 1)], 3: [(0, 71, 1), (1, 74, 1), (2, 79, 1)]}
    for b, q in pn.items(): s.line("piano", q, b, .5, pan=.15, rel=.4)
    fl = {4: [(0, 78, 2), (2, 76, 1)], 5: [(0, 73, 1.5), (1.5, 74, .5), (2, 76, 1)], 6: [(0, 79, 1.5), (1.5, 78, .5), (2, 74, 1)], 7: [(0, 76, 2.8)], 8: [(0, 78, 1), (1, 81, 1), (2, 78, 1)], 9: [(0, 79, 2), (2, 76, 1)], 10: [(0, 79, 1.5), (1.5, 77, .5), (2, 74, 1)], 11: [(0, 74, 1.4), (1.5, 73, 1.4)]}
    for b, q in fl.items(): s.line("flute", q, b, .38, bus="lead", att=.05, rel=.25, pan=.1)
    for b, q in {8: [(0, 62, 3)], 9: [(0, 64, 3)], 10: [(0, 62, 1.5), (1.5, 58, 1.5)], 11: [(0, 57, 3)]}.items(): s.line("horn", q, b, .2, bus="lead", att=.12, rel=.35, pan=-.3)
    t = LIST; s.hit(448474, t, .42, exact=True, cut=1.0); s.note("piano", 38, t, 4.5, .8, "low", rel=.6, exact=True); s.chord("piano", [62, 66, 69, 74, 78], t, 4.4, 1.05, roll=.012, exact=True); s.chord("strings", [50, 57, 62, 66, 69], t, 5.2, .78, bus="pad", att=.06, rel=.5); s.note("flute", 86, t, s.beat * 2.8, .42, "lead", att=.03, rel=.4, exact=True); s.note("horn", 62, t, 3, .26, "lead", att=.06, rel=.6, pan=-.3)
    for i, (b, m) in enumerate([(3, 81), (4, 78), (5, 76), (6, 74)]): s.note("piano", m, t + b * s.beat, 2.4, ramp(.46, .3, i / 3), rel=.5)
    return s, "02 Medium Spaces/01 Rooms/02.0s Prince Hall One-OST.SDIR", .2, dict(keys=1, low=.95, perc=.9, pad=.95, lead=.95)

# ---- 4. 小步舞: playful. Lydian sparkle, short notes, and percussion from latches and typewriters.
def arcade():
    s = Song("arcade", 11, 4, 41)
    C = [(36, 0), (36, 0), (38, 2), (36, 0), (45, 9), (41, 5), (38, 2), (43, 7), (40, 4), (41, 5), (43, 7)]
    tri = {0: [60, 64, 67], 2: [62, 66, 69], 9: [60, 64, 69], 5: [60, 65, 69], 7: [59, 62, 67], 4: [59, 64, 67]}
    for i, m in enumerate([72, 76, 79, 78]): s.note("clar", m, .3 + i * .5, .3, .5, "lead")
    s.hit(160678, .05, .3); s.hit(160678, 1.3, .3); s.hit(177851, 2.25, .4)
    for b, (lo, q) in enumerate(C):
        v = tri[q]; u = b / 10; s.note("ubass", lo, s.t(b), .32, .66, "low", rel=.08); s.note("ubass", lo + 7 if lo < 43 else lo - 5, s.t(b, 2), .3, .56, "low", rel=.08)
        if b >= 6: s.note("ubass", lo + 12, s.t(b, 3.5), .2, .4, "low", rel=.06)
        for q2 in (1, 3): s.chord("guitar", v, s.t(b, q2), .16, .52, roll=.006, rel=.08)
        if b >= 3:
            for q2 in (.5, 1.5, 2.5, 3.5): s.note("clar", v[int(q2) % 3], s.t(b, q2), .16, .27, "lead", pan=-.35, rel=.06)
        if b >= 1:
            for i in range(8): s.hit([160678, 698136, 160678, 177851][i % 4], s.t(b, i / 2), [.26, .1, .18, .14][i % 4], .3 - .15 * (i % 4), cut=.16, hp=700)
        if b >= 4: s.hit(642476, s.t(b), .5, cut=.5); s.hit(642476, s.t(b, 2), .4, cut=.5); s.hit(85699, s.t(b, 1), .22, .2, cut=.3); s.hit(85700, s.t(b, 3), .26, -.2, cut=.3)
        if b >= 8: s.chord("strings", [v[0], v[2]], s.t(b), s.bar, .22, bus="pad", att=.15, rel=.3)
    A = [(0, 79, .4), (.5, 76, .4), (1, 78, .4), (1.5, 79, .4), (2.5, 84, .5)]; B = [(0, 81, .4), (.5, 78, .4), (1, 79, .4), (1.5, 81, .4), (2.5, 86, .5)]
    s.line("flutest", A, 1, .5, bus="lead", pan=.2); s.line("flutest", B, 2, .5, bus="lead", pan=.2); s.line("flutest", [(0, 84, .4), (1, 83, .4), (1.5, 79, .4), (2, 76, .4), (3, 72, .4)], 3, .5, bus="lead", pan=.2)
    s.line("clar", A, 4, .55, tr=-3 + 0, bus="lead", pan=-.1); s.line("clar", [(0, 77, .4), (.5, 74, .4), (1, 76, .4), (1.5, 77, .4), (2.5, 81, .5)], 5, .55, bus="lead", pan=-.1)
    s.line("flutest", B, 6, .52, bus="lead", pan=.2); s.line("clar", [(0, 74, .4), (.5, 71, .4), (1, 72, .4), (1.5, 74, .4), (2.5, 79, .5)], 7, .5, bus="lead", pan=-.1)
    for i in range(8): s.note("flutest", [76, 79, 83, 79, 84, 83, 79, 76][i], s.t(8, i / 2), .2, .46, "lead", pan=.2); s.note("flutest", [77, 81, 84, 81, 86, 84, 81, 77][i], s.t(9, i / 2), .2, .5, "lead", pan=.2)
    s.line("flutest", [(0, 83, .4), (.5, 86, .4), (1, 83, .4), (2, 79, .4), (3, 83, .4)], 10, .54, bus="lead", pan=.2)
    t = LIST; s.hit(642476, t, .8, exact=True); s.hit(381854, t, .34, exact=True); s.note("ubass", 36, t, 1.2, .8, "low", rel=.3, exact=True); s.chord("guitar", [60, 64, 67, 72, 76], t, 3.6, .95, roll=.01, rel=.5, exact=True); s.chord("strings", [60, 67, 74, 76], t, 5.2, .56, bus="pad", att=.05, rel=.5); s.note("flutest", 88, t, .5, .6, "lead", exact=True); s.chord("piano", [72, 76, 79, 84], t, 4, .7, exact=True)
    for i, (b, m) in enumerate([(1, 84), (1.5, 79), (2, 81), (3, 79), (4, 76), (5, 78), (6, 79)]): s.note("clar" if i % 2 else "flutest", m, t + b * s.beat, .35, ramp(.56, .34, i / 6), "lead", pan=.2 - .4 * (i % 2))
    for b in range(1, 9): s.note("guitar", [60, 67, 64, 67, 62, 67, 64, 67][b - 1], t + b * s.beat, 1.0, ramp(.42, .22, b / 8), rel=.3); s.hit(160678, t + b * s.beat, .13, .2, hp=700)
    return s, "03 Small Spaces/01 Rooms/00.8s Drum Booth One-OST.SDIR", .2, dict(low=.95, keys=1, lead=.9, perc=1, pad=.9)

# ---- 5. 地平線: wide and quiet, then the sun. A lift from C to E carries the arrival.
def horizon():
    s = Song("horizon", 8, 4, 53)
    C = [(36, [55, 60, 67]), (36, [57, 62, 66]), (33, [57, 60, 64]), (41, [57, 60, 67]), (36, [55, 60, 64]), (38, [57, 62, 66]), (44, [56, 60, 63]), (35, [54, 59, 63])]
    s.chord("strings", [48, 55, 62], .0, 3.0, .42, bus="pad", att=1.2, rel=.9, bright=3000)
    for b, (lo, v) in enumerate(C):
        u = b / 7; s.chord("strings", v, s.t(b), s.bar * 1.04, ramp(.36, .7, u), bus="pad", att=.4, rel=.7, bright=ramp(2600, 9000, u)); s.note("strings", lo + 12 if lo < 36 else lo, s.t(b), s.bar * 1.02, ramp(.2, .36, u), "pad", att=.3, rel=.6)
        for i in range(8 if b < 6 else 16):
            st = i / 2 if b < 6 else i / 4; m = [v[0], v[1], v[2], v[1]][i % 4] + (12 if b >= 4 and i % 8 >= 4 else 0); s.note("piano", m, s.t(b, st), 1.1, ramp(.24, .4, u) * (1.2 if i % 4 == 0 else 1), pan=.3 - .15 * (i % 4), rel=.3)
        s.note("piano", lo if lo >= 33 else lo + 12, s.t(b), s.bar * .9, ramp(.36, .6, u), "low", rel=.4)
        if b >= 3: s.hit([486140, 486141][b % 2], s.t(b), ramp(.24, .5, u), lp=900, cut=1.6)
        if b >= 5: s.hit([486141, 486140][b % 2], s.t(b, 2.5), ramp(.16, .32, u), lp=900, cut=1.4)
    for b, q in {1: [(0, 62, 2), (2, 66, 2)], 2: [(0, 64, 3)], 3: [(0, 60, 1.5), (1.5, 62, .5), (2, 67, 2)], 4: [(0, 67, 2), (2, 64, 2)], 5: [(0, 66, 1.5), (1.5, 67, .5), (2, 69, 2)], 6: [(0, 68, 2), (2, 67, 1), (3, 63, 1)], 7: [(0, 66, 2), (2, 63, 1.9)]}.items():
        s.line("horn", q, b, ramp(.34, .44, b / 7), bus="lead", att=.08, rel=.45, pan=-.2)
    t = LIST; s.hit(486140, t, .8, exact=True, lp=2200, cut=1.8); s.note("piano", 40, t, 4.6, .85, "low", rel=.7, exact=True); s.chord("strings", [52, 59, 64, 68, 71], t, 5.3, 1.05, bus="pad", att=.05, rel=.5); s.note("strings", 40, t, 5.2, .4, "pad", att=.05, rel=.5); s.chord("piano", [64, 68, 71, 76, 83], t, 4.4, .95, exact=True); s.note("horn", 71, t, 2.6, .5, "lead", att=.04, rel=.8, pan=-.2, exact=True); s.note("flute", 83, t, 3.2, .32, "lead", att=.06, rel=.8)
    for i in range(1, 14): s.note("piano", [64, 71, 76, 71, 66, 71, 78, 71, 64, 71, 76, 71, 78][i - 1], t + i * s.beat / 2, 1.3, ramp(.4, .2, i / 13), pan=.25 - .12 * (i % 4), rel=.4)
    s.note("horn", 66, t + 4 * s.beat, 2.2, .26, "lead", att=.12, rel=.8, pan=-.2)
    return s, "01 Large Spaces/02 Halls/03.9s Prince Hall One-OST.SDIR", .17, dict(pad=1, keys=1, low=.95, perc=1, lead=1)

TRACKS = dict(morning=morning, nightdrive=nightdrive, postcard=postcard, arcade=arcade, horizon=horizon)

def render(a):
    global MAP, FSDIR, DUR, N, LIST
    name, DUR, mp, fs, out = a; DUR = float(DUR); N, LIST = int(SR * DUR), DUR - TAIL; MAP = json.loads(Path(mp).read_text()); FSDIR = Path(fs)
    s, ir, wet, lv = TRACKS[name](); m = mix(s, ir, wet, lv, f"{out}/{name}-{DUR:.0f}.wav")
    db = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
    half = [db(m[int(i * SR / 2):int((i + 1) * SR / 2)]) for i in range(int(DUR * 2))]; tail = [db(m[int((DUR - 2 + i / 10) * SR):int((DUR - 1.9 + i / 10) * SR)]) for i in range(20)]
    tp = 20 * np.log10(np.abs(signal.resample_poly(m, 4, 1, axis=0)).max()); far = sorted(((round(st, 1), i, k) for i, k, st in s.shifts if abs(st) > 5), key=lambda z: -abs(z[0]))
    return f"{name}-{DUR:.0f}", dict(sec=len(m) / SR, tempo=round(s.tempo, 3), bars=len(s.form), lufs=round(pyln.Meter(SR).integrated_loudness(m), 2), tp=round(float(tp), 2), peak_at=float(np.argmax(half) / 2), cue_rise_ms=[round(x * 1000) for x in s.rises], worst_tail_step=round(float(max(a - b for a, b in zip(tail[:-2], tail[1:-1]))), 1), human_ms=round(float(np.std(s.offs) * 1000), 1), far_shifts=far[:4], used=sorted(s.used), ir=ir, curve=[round(float(np.mean(half[i:i + 4]))) for i in range(0, int(DUR * 2), 4)])

if __name__ == "__main__":
    mp, fs, out = sys.argv[1:4]; Path(out).mkdir(parents=True, exist_ok=True); report = {}
    jobs = [(n, d) for n in TRACKS for d in LENGTHS if not sys.argv[4:] or n in sys.argv[4:] or f"{n}-{d}" in sys.argv[4:]]
    with ProcessPoolExecutor(5) as p:
        for n, r in p.map(render, [(n, d, mp, fs, out) for n, d in sorted(jobs, key=lambda j: -j[1])]): report[n] = r; print(n, json.dumps(r, ensure_ascii=False))
    Path(out, "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
