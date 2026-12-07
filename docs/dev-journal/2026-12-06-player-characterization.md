# Existing studio and piano playback baseline

[MUS-16](https://linear.app/music-ai-platform/issue/MUS-16) records the existing players before [MUS-17](https://linear.app/music-ai-platform/issue/MUS-17) introduces a shared transport. The fixture drives the production studio engine and the frozen piano prototype with authored inputs. It compares source-time commands and measures both native browser output and offline Web Audio output as indicated below. [Captured evidence](../evidence/mus-16-player-characterization.json)

The baseline ran in headless Chromium 158.0.8127.108 on macOS 27.0.1, Apple silicon Mac17,2. Both live player contexts ran at 48 kHz.

| Behavior | Studio | Piano prototype |
| --- | --- | --- |
| Play, pause and seek | Recording playback advanced, paused at a fixed position, sought to 1.5 s while paused, and preserved play intent on a playing seek to 1.6 s. | The recording path passed the same command sequence using the media element clock. |
| Source change during play | Replacing the recording session with two stems paused playback and reset the position to zero. | The recording element paused and stayed paused while native MIDI oscillators were scheduled. The first fresh MIDI position and the next advancing position stayed within the wall time elapsed since the switch, with 50 ms allowed for animation frames and media clock quantization. |
| Disposal | Playing state cleared and the owned context closed. | Playing state cleared and the owned context closed. |
| Aligned stems and held note | The two separately panned stems arrived at frame 6000 on their respective channels after a 1.5 s seek. The studio has no MIDI state to reconstruct. | Seeking to 1.5 s retriggered pitch 48 at the MIDI restart anchor, 35 ms into the render. Its key release is at 1.15 s and pedal release at about 1.94 s. The offline output was non-silent during the held-note window. The renderer does not play concurrent stems. |
| 100 loop wraps | No loop command is available. | The MIDI path rendered 101 attacks across the initial pass and 100 wraps, with zero missing or doubled attacks. Its look-ahead queued one attack past the render boundary. The live recording loop also produced 101 attacks with zero missing or doubled attacks in this run. |

The source switch fixture monitors the native recording element and the Web Audio oscillator start independently. Each timed position is captured from a fresh callback after MIDI resumes and schedules a native oscillator. This excludes the cached recording position that pause can publish. A no-op switch, a silent MIDI switch, and a deliberate 500 ms jump on the first delayed MIDI callback each fail their respective check.

The MIDI loop used actual Web Audio nodes in an OfflineAudioContext with controlled timer dispatch. Its measured threshold crossing lagged each scheduled onset by 330 frames, consistent with the synth envelope across the measured range. The headless recording loop used the actual HTMLAudioElement with an AudioWorklet counting PCM impulses between media-element seek events. These runs establish attack counts for the fixtures. Hardware output, live timer load and latency percentiles, Safari and mobile behavior, and recording loop seam silence still need separate measurements. The shared fixture should carry forward both source-change policies explicitly and distinguish a held-note retrigger from sample-continuous seek.

## Reproduction

Use Node 22 and run from `frontend`:

```sh
npm ci
node tests/player-characterization.mjs ../docs/evidence/mus-16-player-characterization.json
```

The runner uses the installed Mac Chrome when present. Set `CHROME_EXECUTABLE` for another browser path, or install Chromium with `npx playwright-core install chromium`. It starts headless and serves its fixture origin entirely through Playwright.

The archived piano half requires the **local-only recovery Git object** `82800c35523b99ec45ddc3a9df82e3e66113b40d`. A fresh clone of the published repository lacks that object and cannot rerun this paired capture by itself. The runner reads two engine modules from the frozen object, installs their three lockfile-pinned MIDI packages in a temporary directory, and removes the directory afterward. It leaves the archive and repository dependency manifests untouched. The raw evidence is available in every checkout.

On Node 22.23.5, lint, typecheck, 40 unit tests, production build and all 12 existing offline browser render regressions passed.
