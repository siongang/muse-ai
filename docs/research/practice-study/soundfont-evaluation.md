# SoundFont evaluation

This first [MUS-59](https://linear.app/music-ai-platform/issue/MUS-59/evaluate-timestamped-midi-instrument-adapters-and-soundfont-playback) experiment tests whether a SoundFont worklet can follow an existing Web Audio clock. The browser fixture schedules two MIDI parts, a cached PCM comparison sample and an impulse using one AudioContext. It compares the same piano pitch, velocity and key-release time with CC64 down and with no pedal, and checks separate dry channel routing and how the wrapper handles events already queued when a stop command arrives.

## Measured behavior

Three takes per browser, Apple M5, 48 kHz, SpessaSynth lib 4.4.13 and core 4.4.16. The timing is relative to the impulse measured in the audio graph and includes the instrument attack. Onset is the first sample with absolute amplitude above `0.0001` (−80 dBFS). Peak measurements use the absolute sample values without that threshold. The PCM comparator uses a generated decaying tone to establish the timing of a buffer source. It offers no piano sound-quality comparison.

| Measurement | Chrome 158.0.8127.108 | Playwright WebKit 26.5 |
|---|---:|---:|
| Bank and synth ready, fetch excluded | 29.9–37.3 ms | 13–45 ms |
| Piano first audible frame after click | 7.2–12.5 ms | 7.2–36.5 ms |
| Second program after click | 1.0–6.3 ms | 1.0–30.3 ms |
| Cached PCM sample after click | 0 frames | 0 frames |
| Peak of future note after `stopAll(true)` | 0.079 | 0.079 |
| Peak with that old output path closed | 0 | 0 |

CC64 held the piano through key release in both browsers. The runner compares the pedal-down signal and the matched natural release tail 60–130 ms after key release, then checks for decay 240–320 ms after pedal lift. In the follow-up on Chrome 159.0.8154.59 and WebKit 26.5, the pedal-down peak exceeded the matched control in all six takes (0.049–0.055 versus 0.025–0.048). After pedal lift the peak fell to 0.0016–0.0032. The cancellation result requires an audible peak on the ungated control in each take. All six measured 0.079 before the gate and 0 after it. The follow-up worklet SHA-256 is `756740905886bf994faa2232fd22715899f63ddae619e2ac7bf42bd31d232655`. The native browser output device was outside the measurement. The first take was slower in both browsers. These timings contain render-block scheduling and sample attack, so they are unsuitable as a single latency compensation value.

The stop command stops active voices and leaves the queued future note intact in this experiment. A transport discontinuity needs a generation-aware scheduler that drops pending MIDI before dispatch, or an output path dedicated to the old generation that can be closed permanently. Closing and reopening the same path could make old notes audible again. Before recycling an output route, establish when the worklet has consumed every event previously queued on it.

The library and core are Apache-2.0. The 5,994,284-byte TimGM6mb bank used for the experiment is GPL-2.0 and is supplied locally. Its SHA-256 is `82475b91a76de15cb28a104707d3247ba932e228bada3f47bba63c6b31aaf7a1`. The library and bank stay optional for this probe. [SpessaSynth lib source](https://github.com/spessasus/spessasynth_lib) · [TimGM6mb source and license](https://github.com/arbruijn/TimGM6mb)

## Loop and seek probe

The second probe schedules one 125 ms phrase and 100 wraps from the production `Clock` on one AudioContext. Each occurrence plays A4 under CC64, releases the key, measures the sustained voice, lifts the pedal and issues CC120. The channel is silent before the next wrap. A seek into the pedal-held phrase re-anchors the clock and retriggers A4 on a fresh channel. Its release follows the new clock mapping. Two taps on the old channel compare the deliberately stale queued attack with and without a permanently closed gain.

One headless run per browser on Apple M5 at 44.1 kHz, with the same library, core and bank as above.

| Measurement | Chrome 159.0.8154.59 | Playwright WebKit 26.5 |
|---|---:|---:|
| Occurrences with attack and sustain | 101 / 101 | 101 / 101 |
| First audible frame after scheduled note-on, min / median / p95 / max | 6.5 / 8.0 / 9.3 / 9.4 ms | 9.4 / 10.9 / 12.2 / 12.3 ms |
| Peak across all wrap reset windows | 0 | 0 |
| Seek retrigger / subsequent reset peak | 0.065 / 0 | 0.065 / 0 |
| Stale queued attack peak, control / closed route | 0.065 / 0 | 0.065 / 0 |

The repeated phrase uses one synth and one MIDI channel. The seek adds one channel and leaves the retired route closed through its known stale-event window. This probe prequeues the full phrase sequence and tests one discontinuity. It does not exercise the engine scheduler's rolling look-ahead, simultaneous cancellation at wrap boundaries, repeated seek with route reuse, velocity changes, or controller reconstruction from arbitrary MIDI data. The peak and onset windows verify the expected attacks and silence without resolving individual synth voices. The seek attack is an approximation that can be heard again on entry. Real pedal lift and long release tails still need listening against the target piano.

## Local preview and bank choice

TimGM6mb is a practical reproducible local reference. The supplied 5.72 MiB SF2 contains 5,787,216 bytes of 16-bit sample data. Expanding all 2,893,608 sample values once to float32 would take 11.04 MiB. The retained input and one same-size preparation copy can temporarily account for another 11.43 MiB. These figures describe payloads and one possible expansion, not measured worklet heap or browser RSS. Avoid using a full bank copy per transport generation.

For a local preview, use the pinned, locally supplied TimGM6mb bank with the experiment's loopback-only runner. A distributable piano preview should evaluate a pinned, documented piano subset of a bank with reviewed redistribution terms. MS Basic is a candidate with MIT notices in the MuseScore distribution sources. GeneralUser GS has sample-provenance caveats in its terms, so leave it out of the preview candidate set. Neither alternate bank was loaded for these measurements. The later [MUS-83 piano asset](acoustic-piano-bank.md) uses the MS Basic acoustic grand. [MS Basic source notices](https://github.com/Meowchestra/SoundFonts/blob/main/LICENSE) · [GeneralUser GS author and license information](https://schristiancollins.com/generaluser.php)

## Reproduce

From `frontend/`, with the repository's development dependencies installed:

```sh
npm install --prefix /tmp/musicai-sf-eval spessasynth_lib@4.4.13 spessasynth_core@4.4.16
npx playwright-core install chromium webkit
node tests/soundfont/run.mjs /path/to/TimGM6mb.sf2 /tmp/musicai-sf-eval/node_modules chromium /tmp/soundfont-chromium.json
node tests/soundfont/run.mjs /path/to/TimGM6mb.sf2 /tmp/musicai-sf-eval/node_modules webkit /tmp/soundfont-webkit.json
```

Set `SOUNDFONT_BROWSER_EXECUTABLE` to use an installed browser executable. The report records the installed library and core package versions from the supplied module directory, plus a SHA-256 fingerprint of the worklet file actually served. The fixture logs the absolute frame measurements and synth setup time for each take, plus attack offsets and peak levels for the wrap and seek checks.

Production adapter selection still requires repeated discontinuities under rolling look-ahead, accounting for channel and queue reclamation, physical-device Safari and audio-output checks, a sampled-piano comparison, and measured sustained CPU and decoded memory.
