# A metronome for solo piano with rubato

MUS-75 · Listening experiment · 16 December 2026

Start with eight pulses and accents off. Switch to four if the click loses the pianist through a tempo change. Keep all MIDI events and the audio clock intact. A practice window may cross a bar or phrase boundary. The listener can set a meter and first accent explicitly. Neither is inferred from the length of a window.

## What we measured

One local 124.122 s performance, transcribed once with Transkun 2.0.1, supplied 1,333 notes and 160 pedal events. Every row below uses that same MIDI. The [PM2S interval head](tracker-pipelines.md) gave a median of 350 ms per beat (171 BPM). The median spacing in the decoded beats was 345.7 ms (174 BPM). Of 67 proposed downbeats, 66 matched decoded beats within 70 ms. We retained the other observation separately.

| Click | Events | Sections | Change p90 | Worst change | Distance median / p90 |
|---|---:|---:|---:|---:|---:|
| Detected | 313 | — | 30.7% | 106.7% | 0 / 0 ms |
| Follow 4 | 315 | 78 | 8.0% | 31.0% | 20 / 98 ms |
| Follow 8 | 315 | 39 | 1.7% | 23.4% | 35 / 129 ms |
| Follow 16 | 315 | 20 | 0.0% | 15.1% | 79 / 165 ms |
| Steady | 328 | 1 | 0.0% | 0.0% | 79 / 152 ms |

Change measures the absolute difference between consecutive click intervals divided by the earlier interval. Most adjacent intervals in a long, constant-tempo window are equal by construction. Distance measures each detected beat to the nearest click, with no one-to-one constraint. Percentiles use the sorted value at floor((n − 1) × p). These diagnostics measure regularity and departure from PM2S. They cannot establish which pulse a musician prefers, whether it drifts by a whole beat or where a phrase ends.

No row had five events within one second, including Detected. On this recording the earlier Beat This peak decoder had 38 overlapping windows with five or more events and Consensus had four. The listening comparison gave little reason to pursue Consensus as the piano default. Running the lab's audio path afresh produced a different transcription with 299 PM2S beats. Keep that run separate from these paired results.

## Reproduce with a performance MIDI

Use a trusted local [PM2S checkout](https://github.com/cheriell/PM2S/tree/9586f91cd16aaa50dbb82f720f6a34a3e0186f47) as `PM2S_ROOT` and the [released checkpoint](https://zenodo.org/records/10520196). The run used Python 3.11, torch 2.9.1, NumPy 1.26.4, pretty_midi 0.2.11.post0 and PM2S v1.1. Checkpoint SHA-256 was `939e0181f119a473200aece6307906e3dee69d4e2c44abcc878755bf6a18beb6`. No runtime registration or application dependency is required. The CLI writes local research JSON. Use a fresh output path.

```sh
PYTHONPATH="backend:$PM2S_ROOT" OMP_NUM_THREADS=4 python backend/scripts/dev/inspect_pm2s_tempo.py performance.mid \
  --checkpoint /path/to/RNNJointBeatModel.pth --output /tmp/tempo.json
node --test frontend/tests/tempo/practice-pulse.test.mjs
# Supply the actual audio duration in seconds, including silence after the last note.
node --input-type=module - /tmp/tempo.json 124.122 <<'JS'
import fs from 'node:fs';
import { practicePulse } from './frontend/tests/tempo/practice-pulse.mjs';
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
data.duration = Number(process.argv[3]);
for (const options of [{size:4}, {size:8}, {size:16}, {steady:true}]) {
  const {beats, sections} = practicePulse(data, options);
  console.log(options, beats.length, sections.length, sections.slice(0, 3));
}
JS
```

The provider averages simultaneous notes' interval distributions, ignores bin zero and takes the weighted median of the strongest five-bin window. Window mass is uncalibrated. Two CPU runs took 1.33 and 1.46 s with identical JSON. The decoded beats matched the upstream processor for this MIDI.

The click uses one median interval hint per detected gap, with plausible observed durations as fallback (40–228 BPM). A neighborhood median sets the scale for dropping short extras and filling near-integer gaps. Long breaks restart the click. Follow divides the span between chosen anchors evenly, folding a short final group into the previous one. Steady uses the global median period. The two additional clicks in Follow are hypotheses. Compare against original audio through the accelerations and releases before promoting any default.
