"""Narration (Kokoro TTS), word timings, an original synthesized piano score, and the final mix.

usage: python3 gen_audio.py <kokoro-v1.0.onnx> <voices-v1.0.bin>
writes build/timeline.json and build/mix.wav
"""
import json, os, sys, re
import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve, butter, lfilter

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, "build")
os.makedirs(BUILD, exist_ok=True)
story = json.load(open(os.path.join(HERE, "story.json")))
rng = np.random.default_rng(7)


def resample(x, sr_in):
    n = int(len(x) * SR / sr_in)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def trim(x, thr=0.01):
    idx = np.where(np.abs(x) > thr)[0]
    return x[max(0, idx[0] - 400): idx[-1] + 2000] if len(idx) else x


# ---------- narration ----------
from kokoro_onnx import Kokoro
k = Kokoro(sys.argv[1], sys.argv[2])
INTRO = 0.6
t = INTRO
clips, lines = [], []
for i, ln in enumerate(story["lines"]):
    audio, sr = k.create(ln["text"], voice=story["voice"], speed=story["speed"], lang="en-us")
    a = trim(resample(np.asarray(audio, dtype=np.float32), sr))
    dur = len(a) / SR
    # word timings: weight each word by its length (+ extra for trailing punctuation pauses)
    words = ln["text"].split()
    wts = []
    for w in words:
        core = re.sub(r"[^\w']", "", w)
        wts.append(len(core) + 2.2 + (2.5 if re.search(r"[,.?!]$|\.\.\.$", w) else 0))
    wts = np.array(wts) / sum(wts)
    starts = np.concatenate([[0], np.cumsum(wts)[:-1]]) * dur * 0.97
    caps = [{"w": re.sub(r"[\"“”.,!…]", "", w), "t": round(t + s, 3)} for w, s in zip(words, starts)]
    shot_start = t - (0.25 if i else INTRO)
    lines.append({**ln, "start": round(shot_start, 3), "speech": round(t, 3), "dur": round(dur, 3), "words": caps})
    clips.append((t, a))
    t += dur + ln.get("after", 0.3)
TOTAL = t + 0.4
for i, ln in enumerate(lines):
    ln["end"] = lines[i + 1]["start"] if i + 1 < len(lines) else round(TOTAL, 3)

N = int(TOTAL * SR)
narr = np.zeros(N, np.float32)
for st, a in clips:
    s = int(st * SR)
    narr[s:s + len(a)] += a[: N - s]
narr /= np.max(np.abs(narr)) + 1e-9

# ---------- music: soft reverb piano, D minor, ~70 bpm ----------
def note_hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def piano(m, dur, vel):
    f = note_hz(m)
    n = int(dur * SR)
    tt = np.arange(n) / SR
    out = np.zeros(n, np.float32)
    for h, amp in enumerate([1, .45, .22, .12, .07, .04], 1):
        fh = f * h * (1 + 0.0004 * h * h)
        if fh > 9000:
            break
        out += amp * np.sin(2 * np.pi * fh * tt) * np.exp(-tt * (1.1 + h * 0.9))
    out *= (1 - np.exp(-tt * 400))  # soft hammer
    return out * vel


def pad(ms, dur, vel):
    n = int(dur * SR)
    tt = np.arange(n) / SR
    env = np.minimum(1, tt / 1.2) * np.minimum(1, (dur - tt) / 1.2).clip(0)
    out = np.zeros(n, np.float32)
    for m in ms:
        for d in (-0.08, 0.08):
            out += np.sin(2 * np.pi * note_hz(m + d) * tt) + 0.2 * np.sin(4 * np.pi * note_hz(m + d) * tt)
    return out * env * vel / len(ms)


def add(buf, s, x):
    i = int(s * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(x))
    buf[i:j] += x[: j - i]


bpm = 70
beat = 60 / bpm
bar = beat * 4
reveal = next(l["start"] for l in lines if l["shot"] == "reveal")
low_a = next(l["start"] for l in lines if l["shot"] == "jarPush")
# chord tones as MIDI (root position voicings around middle C)
CH = {"Dm": [50, 57, 62, 65, 69], "Bb": [46, 53, 58, 62, 65], "F": [41, 48, 57, 60, 65], "C": [48, 55, 60, 64, 67],
      "Gm": [43, 50, 58, 62, 67], "A": [45, 52, 61, 64, 69]}
prog_a = ["Dm", "Bb", "F", "C"]
prog_b = ["Bb", "F", "C", "Dm"]
MEL = [74, 72, 69, 72, 77, 76, 72, 69]

piano_buf = np.zeros(N, np.float32)
pad_buf = np.zeros(N, np.float32)
bars = int(TOTAL / bar) + 1
for b in range(bars):
    t0 = b * bar
    section = "lift" if t0 >= reveal - 0.01 else ("low" if t0 >= low_a else "intro")
    name = (prog_b if section == "lift" else prog_a)[b % 4]
    tones = CH[name]
    vel = {"intro": .5, "low": .32, "lift": .7}[section]
    add(piano_buf, t0, piano(tones[0] - 12, bar * 1.4, vel * .9))  # bass
    pattern = [1, 2, 3, 4, 3, 2, 3, 4] if section != "low" else [1, 3, 2, 4]
    step = bar / len(pattern)
    for j, p in enumerate(pattern):
        add(piano_buf, t0 + j * step + rng.normal(0, 0.006), piano(tones[p], 2.6, vel * (0.55 + 0.1 * rng.random())))
    if section == "lift" or (section == "intro" and b % 2 == 1):
        for j in range(2):
            add(piano_buf, t0 + j * bar / 2, piano(MEL[(b * 2 + j) % len(MEL)] + (12 if section == "lift" else 0), 3, vel * .45))
    add(pad_buf, t0, pad(tones[1:4], bar + 1.2, {"intro": .10, "low": .13, "lift": .16}[section]))

# reverb
ir_t = np.arange(int(2.8 * SR)) / SR
ir = rng.normal(0, 1, len(ir_t)).astype(np.float32) * np.exp(-ir_t * 2.4)
b_lp, a_lp = butter(2, 5000 / (SR / 2))
ir = lfilter(b_lp, a_lp, ir)
dry = piano_buf + pad_buf
wet = fftconvolve(dry, ir)[:N]
music = 0.55 * dry / (np.max(np.abs(dry)) + 1e-9) + 0.6 * wet / (np.max(np.abs(wet)) + 1e-9)

# sparkle chimes on glow moments and star drops
sfx = np.zeros(N, np.float32)
for l in lines:
    if l.get("flash") or l["shot"] in ("jarDrop",):
        at = l["start"] + (1.4 if l["shot"] == "jarDrop" else 0.0)
        for j in range(9):
            m = 84 + [0, 3, 7, 10, 12, 15, 19, 22, 24][j]
            add(sfx, at + j * 0.045, piano(m, 2.0, 0.25))
sfx = sfx + 0.8 * fftconvolve(sfx, ir)[:N] / 6

# fade in/out
fade = np.ones(N, np.float32)
fi, fo = int(1.0 * SR), int(3.0 * SR)
fade[:fi] = np.linspace(0, 1, fi)
fade[-fo:] = np.linspace(1, 0, fo)

# duck music under the voice
env = np.convolve(np.abs(narr), np.ones(2205) / 2205, "same")
duck = 1 - 0.35 * np.clip(env / 0.05, 0, 1)
mix = (0.95 * narr + 0.30 * music * duck + 0.18 * sfx) * fade
mix /= np.max(np.abs(mix)) / 0.89
sf.write(os.path.join(BUILD, "mix.wav"), np.stack([mix, mix], 1), SR)
sf.write(os.path.join(BUILD, "music.wav"), music * fade * 0.8 / np.max(np.abs(music)), SR)
json.dump({"title": story["title"], "total": round(TOTAL, 3), "lines": lines}, open(os.path.join(BUILD, "timeline.json"), "w"), indent=1)
print("total", round(TOTAL, 2), "s,", len(lines), "lines")
