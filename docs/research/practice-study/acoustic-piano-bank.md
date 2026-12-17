# Acoustic piano bank

[MUS-83](https://linear.app/music-ai-platform/issue/MUS-83) uses the acoustic grand preset from MuseScore Studio's MS Basic SoundFont. The asset is derived from bank 0, program 0 of [MuseScore Studio v4.6.5](https://github.com/musescore/MuseScore/tree/653f38d8ea80ebd2b084c2b5e5521a32b00983c7/share/sound). The source tree publishes the [MIT terms and attribution](https://github.com/musescore/MuseScore/blob/653f38d8ea80ebd2b084c2b5e5521a32b00983c7/share/sound/MS%20Basic_License.md). A copy accompanies the generated asset under `frontend/public/instruments/`.

The generator uses SpessaSynth core 4.4.16, the synthesis core from the [MUS-59 experiment](soundfont-evaluation.md). It renders each of the 88 piano keys dry at MIDI velocity 90 at 24 kHz, averages the stereo channels into mono, and applies a fade before each sample ends. Bass samples last up to six seconds and treble samples last at least three seconds. Playback gain can still follow note velocity. The bank contains one recorded timbre per key and has no separate mechanical release or pedal noises. Callers supply each note's pedal-resolved end and the transport schedules the resulting clip on the shared clock. MIDI pitches outside the acoustic keyboard should use the electric bank in Study.

## Reproduction

Download the [pinned source SoundFont](https://raw.githubusercontent.com/musescore/MuseScore/653f38d8ea80ebd2b084c2b5e5521a32b00983c7/share/sound/MS%20Basic.sf3). From `frontend/`, with Node and FFmpeg installed:

```sh
npm install --prefix /tmp/musicai-bank-tool spessasynth_core@4.4.16
node scripts/render-acoustic-piano.mjs /path/to/MS-Basic.sf3 \
  /tmp/musicai-bank-tool/node_modules/spessasynth_core/dist/index.js \
  public/instruments/ms-basic-grand-v1.flac

npx playwright-core install chromium webkit
node tests/acoustic-piano.mjs
```

| Asset | Size | SHA-256 |
| --- | ---: | --- |
| Original SF3 | 51,278,610 bytes | `5ea2375e8bd7d8e71def1036978c1621e85b66934169b6a2744b27b9b3c2d99c` |
| Local FLAC, FFmpeg 9.1 | 3,154,781 bytes | `3d7873efbbf349303037a1d15fd8866cdec1972f48be74d39fd78d349cfa4df6` |

The 9,504,000 mono frames occupy 38,016,000 bytes at float32. Each requested key is copied once into a cached buffer for the existing note renderer. With all keys requested, both representations account for 76,032,000 bytes of sample data before browser overhead. Preparation uses an offline decode context configured at the bank's sample rate. It creates no additional playback clock or browser-side synth.

## Local verification

On Apple Silicon, Chromium 151.0.7922.34 loaded and decoded the bank over loopback in 66 ms. Playwright WebKit 26.5 took 135 ms. Each read all 88 strikes and used the actual shared transport at 48 kHz to seek into a bass note two seconds into its pedal-held tail. The tail peaked at 0.0061 and the post-lift window was silent in both. Pausing before rendering canceled the audible tail and queued note in both browsers. Frontend checks and production build passed. Network cold-start outside loopback, mobile memory and audio output, Study's live sound control, and subjective listening approval are pending.
