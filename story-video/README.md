# The Star Jar

A 59-second vertical (9:16) story video in the style of "what if" blocky-3D story shorts:
chunky toy-like characters in a low-poly town, a cinematic warm grade with bloom and bokeh,
one narrator, a soft piano bed, and a single bold word on screen at a time.

`the-star-jar.mp4` is the finished video (720×1280, 30 fps, AAC audio).

## Style recipe (taken from the reference video)

| Element | What the reference does | How it is rebuilt here |
|---|---|---|
| Look | Blocky toy characters (box torso and limbs, rounded head, painted face), low-poly suburb, soft shadows | three.js boxes and rounded boxes, canvas-painted faces with 7 expressions |
| Lighting | Golden hour, dusk pink and moonlit-navy presets, warm lamps at night | Sky gradient + sun + hemisphere presets (`day`, `golden`, `dusk`, `night`, `inNight`, `inDay`) |
| Lens | Wide lens, low or over-the-shoulder angles, slow push-ins, slight handheld drift | Orbit cameras that ease between two framings, with a small sine-based shake |
| Post | Bloom, foreground bokeh discs, vignette, warm tint, film grain, slight chromatic fringe | UnrealBloom + a grade pass + bokeh sprites near the lens |
| Transitions | Hard cuts every 1–4 s; white "glow flash" on magic or turning-point beats | One shot per narration line; `"flash": true` on a line fades in from white |
| Captions | One word at a time, white heavy sans with a black outline, just below centre, no punctuation | Montserrat ExtraBold 58 px, 10 px black stroke, tiny pop-in, at 58.5 % height |
| Story shape | "In this town, everyone has …" rule → small everyday clues → crisis → twist → one-line ending | The same shape, with a new world rule: every couple shares a star jar |
| Sound | Narrator up front, quiet reverb-heavy minor-key piano/pad underneath, music tail after the last line | Kokoro TTS narration, an original synthesized piano score in D minor that lifts at the reveal, sparkle chimes on glow beats |

## Rebuild it

Requires Python 3 (`pip install kokoro-onnx soundfile librosa`), Node 18+, ffmpeg and Playwright's Chromium.

```bash
npm install
# narration voice model (about 350 MB), from the kokoro-onnx GitHub releases
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
python3 gen_audio.py kokoro-v1.0.onnx voices-v1.0.bin   # build/timeline.json + build/mix.wav
node render.mjs stills 5 20 40                          # quick look at chosen moments
node render.mjs video 30                                # build/the-star-jar.mp4
```

## Make a new episode

1. Edit `story.json`: each line is one narration line and one shot (`shot` is a key in `SHOTS` in `scene.js`), `after` is the pause after it, and `flash` adds the white glow-in. `voice` can be any Kokoro voice (for example `am_michael`, `af_bella`).
2. Add or adjust shots in `SHOTS` in `scene.js`. Each shot is a pure function of time that places the characters, picks a light preset and frames the camera with `oc(target, target2, [yaw, pitch, dist], [yaw, pitch, dist], ...)`.
3. Run `gen_audio.py`, then `render.mjs`.
