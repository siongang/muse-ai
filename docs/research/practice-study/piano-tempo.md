# A metronome for solo piano with rubato

MUS-75 · Listening experiment · 16 December 2026

The [follow-up listening pass](#follow-up-listening--mus-77) favors four pulses with accents off. The initial eight-pulse comparison is retained below. Keep all MIDI events and the audio clock intact. A practice window may cross a bar or phrase boundary. The listener can set a meter and first accent explicitly. Neither is inferred from the length of a window.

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

## Follow-up listening · MUS-77

The listener preferred four beats to eight, rejected Steady on this performance and heard dragging around 0:54. Use four as the comparison baseline. Keep recovery optional until a listener checks more performances. The [tracker source audit](tracker-pipelines.md) covers how the lab and the upstream players derive their clocks.

### Isolating one slowdown

The 1,333-note MIDI has a four-beat Follow window from 53.400 to 55.781 s. It spans **five** intervals because of the existing missing-pulse rule and the available boundary anchors. Decoded beats remain about 520 ms apart as the note-level interval signal returns to roughly 340 ms. The earlier gap from 52.810 to 53.400 s has evidence for a real slowdown.

The [offline variant](../../../frontend/tests/tempo/rubato-pulse.mjs) requires a local tempo minimum more than 5% below both adjacent windows. Within it, at least two consecutive decoded gaps must each span 1.2–1.65 predicted intervals and accumulate 0.7–1.3 of an extra interval. Each gap needs distinct onsets covering at least a quarter of its duration, with interval window mass at least 0.65. These thresholds are listening hypotheses. The algorithm adds at most one count, respects the existing upper tempo limit and keeps both boundaries fixed. It leaves gradual changes, breaks and unsupported endings alone.

| Input | Detected | Follow 4 | With recovery | Changed recording time |
|---|---:|---:|---:|---|
| Same Study MIDI | 313 | 315 | 316 | 53.400–55.781 s, 126 → 151 BPM |
| Separate lab transcription of the same take, 1,322 notes | 299 | 302 | 303 | 5.485–7.401 s, 125 → 157 BPM |
| Short piano example | 23 | 22 | 22 | None |

No variant above with recovery had five clicks in one second. The lab transcription already placed the section at 53.410 s near 154 BPM. This difference is why a comparison should reuse a single MIDI. A preliminary rule also sped up the 85.560–87.114 s acceleration from 154 to 193 BPM. The local minimum check excludes that ambiguous change. With manual accents enabled, an extra count can shift subsequent grouping even though later click times stay identical.

Run `node --test frontend/tests/tempo/*.test.mjs`. Reuse the CLI JSON and duration above with `rubatoPulse(data)` from the linked module. Compare `recoveries` with the ordinary four-beat output. For the 50–61 s listening excerpt, both stereo renders used the same PCM and unaccented 915 Hz click. The comparison found 27 versus 28 clicks, 23 shared starts and identical PCM outside changed click windows.

### DuET as a reference

The local [DuET](https://huggingface.co/Wayne42/DuET) pipeline on the same MIDI produced a two-staff MusicXML part with 79 measures, 317 pulses and no five-click windows. Measure 37 spans 53.400–54.961 s at an average of 154 BPM. The revised Follow click lands at 54.987 s, 26 ms after the estimated start of measure 38. DuET varies the spacing inside the measure. Its last measure changes from 4/4 to 5/4 and needs manual inspection. Independently running the lab audio path produced the same counts. Corresponding DuET bar starts differed by a median of 4.7 ms between transcriptions.

This is agreement between estimates on one take. It cannot validate beat accuracy, engraving or true bar numbers. Keep the original recording and performance MIDI as the timing reference. The [model card](https://huggingface.co/Wayne42/DuET) and downloaded checkpoint identify [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Keep those weights out of a commercial build unless separately authorized. No score, recording, generated MIDI or weights accompany this experiment.
