# SoundFont evaluation

This first [MUS-59](https://linear.app/music-ai-platform/issue/MUS-59/evaluate-timestamped-midi-instrument-adapters-and-soundfont-playback) experiment tests whether a SoundFont worklet can follow an existing Web Audio clock. The browser fixture schedules two MIDI parts, a cached PCM comparison sample and an impulse using one AudioContext. It checks sustain, separate dry channel routing and how the wrapper handles events already queued when a stop command arrives.

## Measured behavior

Three takes per browser, Apple M5, 48 kHz, SpessaSynth lib 4.4.13 and core 4.4.16. The timing is relative to the impulse measured in the audio graph and includes the instrument attack. The PCM comparator uses a generated decaying tone to establish the timing of a buffer source. It offers no piano sound-quality comparison.

| Measurement | Chrome 158.0.8127.108 | Playwright WebKit 26.5 |
|---|---:|---:|
| Bank and synth ready, fetch excluded | 29.9–37.3 ms | 13–45 ms |
| Piano first audible frame after click | 7.2–12.5 ms | 7.2–36.5 ms |
| Second program after click | 1.0–6.3 ms | 1.0–30.3 ms |
| Cached PCM sample after click | 0 frames | 0 frames |
| Peak of future note after `stopAll(true)` | 0.079 | 0.079 |
| Peak with that old output path closed | 0 | 0 |

CC64 held the piano through key release in both browsers. The native browser output device was outside the measurement. The first take was slower in both browsers. These timings contain render-block scheduling and sample attack, so they are unsuitable as a single latency compensation value.

The stop command stops active voices and leaves the queued future note intact in this experiment. A transport discontinuity needs a generation-aware scheduler that drops pending MIDI before dispatch, or an output path dedicated to the old generation that can be closed permanently. Closing and reopening the same path could make old notes audible again. Check the retirement and resource behavior over 100 wraps before using per-generation outputs in production.

The library and core are Apache-2.0. The 5,994,284-byte TimGM6mb bank used for the experiment is GPL-2.0 and is supplied locally. Its SHA-256 is `82475b91a76de15cb28a104707d3247ba932e228bada3f47bba63c6b31aaf7a1`. The library and bank stay optional for this probe. [SpessaSynth lib source](https://github.com/spessasus/spessasynth_lib) · [TimGM6mb source and license](https://github.com/arbruijn/TimGM6mb)

## Reproduce

From `frontend/`, with the repository's development dependencies installed:

```sh
npm install --prefix /tmp/musicai-sf-eval spessasynth_lib@4.4.13
npx playwright-core install chromium webkit
node tests/soundfont/run.mjs /path/to/TimGM6mb.sf2 /tmp/musicai-sf-eval/node_modules chromium /tmp/soundfont-chromium.json
node tests/soundfont/run.mjs /path/to/TimGM6mb.sf2 /tmp/musicai-sf-eval/node_modules webkit /tmp/soundfont-webkit.json
```

Set `SOUNDFONT_BROWSER_EXECUTABLE` to use an installed browser executable. The fixture logs the absolute frame measurements and synth setup time for each take.

Production adapter selection still requires measured 100-wrap cancellation, seek reconstruction, physical-device Safari and audio-output checks, a licensed sampled-piano comparison, and sustained CPU and decoded-memory measurements. The output-gate result is the first cancellation test for that work.
