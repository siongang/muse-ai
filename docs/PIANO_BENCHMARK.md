# Initial piano model comparison

Scope after workspace separation: descriptions of the mixed working tree and piano/optional-provider prototype below are historical evidence from the preserved local recovery checkout. They do not establish those changes on main or in the isolated engine PR. See [current execution order and worktree ownership](PLAN.md#current-execution-order-and-worktree-ownership); source code and Linear remain authoritative for current availability.

The December 6 comparison favored Transkun V2 at its 15 ms minimum note length for the
recorded excerpt. ByteDance was faster and close on onsets, with a different sustain
interpretation. Basic Pitch remains the default provider.

## Fixtures and method

- **Rendered phrase:** An original 8.14-second phrase with 36 notes, chords, short runs, and
  four pedal intervals. The reference MIDI was rendered through the macOS General MIDI
  acoustic grand piano before transcription.
- **Recorded excerpt:** The first 12 seconds of Scarlatti's Sonata K. 525 from the
  [MAESTRO v3 test split](https://magenta.tensorflow.org/datasets/maestro). The source is
  `2008/MIDI-Unprocessed_09_R3_2008_01-07_ORIG_MID--AUDIO_09_R3_2008_wav--2.wav`.
  The reference has 128 completed notes and three complete pedal intervals in the clip.
  The recording and its reference MIDI were used locally and are not bundled.

All runs used CPU on Apple Silicon, Python 3.11, Basic Pitch's Core ML checkpoint, and
PyTorch 2.9.1 for the two optional providers. Each row represents a fresh process running
the same clip twice. Warm times are measured on the second run. The 50 ms and 15 ms
minimums reflect the providers' current defaults.

| Clip | Provider | Minimum | Notes found | Onset F1 | Onset + offset F1 | Pedal F1 | Cold / warm | Peak RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Rendered | Basic Pitch | 50 ms | 92 | 0.562 | 0.062 | 0.000 | 0.52 / 0.10 s | 459 MiB |
| Rendered | Transkun | 15 ms | 37 | 0.986 | 0.000 | 0.000 | 6.64 / 5.23 s | 1,795 MiB |
| Rendered | ByteDance | 15 ms | 37 | 0.986 | 0.000 | 0.000 | 4.09 / 1.69 s | 1,441 MiB |
| Recorded | Basic Pitch | 50 ms | 155 | 0.763 | 0.099 | 0.000 | 0.46 / 0.12 s | 465 MiB |
| Recorded | Transkun | 15 ms | 124 | 0.976 | 0.921 | 0.800 | 6.23 / 5.18 s | 2,073 MiB |
| Recorded | ByteDance | 15 ms | 121 | 0.964 | 0.884 | 0.667 | 6.51 / 4.54 s | 1,938 MiB |

Onset scores match pitch and onset within 50 ms. Offset-aware scores use 50 ms or 20%
of the reference note length, whichever is larger. The table compares actual exported
MIDI ends against reference key releases. ByteDance trained with pedal-extended
offsets, so its offset score and Transkun's release score measure different targets.
Pedal F1 compares complete down/up intervals after converting CC64 values to pedal state
at a threshold of 64.

The minimum length mattered on the recorded excerpt. Of the 128 reference notes, 91
released in under 50 ms. At 50 ms, Transkun found 32 notes with onset F1 of 0.400 and
ByteDance found 46 with onset F1 of 0.517. Basic Pitch's onset F1 fell from 0.763 to
0.735 at 15 ms as more extra notes appeared. This is why the provider supplies the
default minimum.

The rendered fixture exposes a separate weakness. The two piano models found almost
every onset, but the predicted notes often lasted until pedal release, so none met the
key-release offset tolerance. Neither model reliably matched the rendered pedal
intervals. These two clips support testing Transkun first. Broader listening tests
across recordings, phones, and heavy pedal use are still needed before a public default.

## Reproduce

Create a dedicated Python 3.11 environment and install the chosen provider runtime.
Use the [Transkun setup](../backend/README.md#transkun-for-solo-piano) for the example below.
From the repository root, with that environment active, install the benchmark dependencies
and supply a local audio excerpt and independently authored or annotated reference MIDI on
the same timeline.

```bash
python -m pip install -r backend/requirements-piano-benchmark.txt
PYTHONPATH=backend python backend/scripts/dev/measure_piano_transcription.py \
  /path/to/excerpt.wav /path/to/reference.mid --provider transkun_v2 > benchmark.json
```

For `basic_pitch_v2`, use an environment with Basic Pitch installed. Either provider
accepts an optional positive `--minimum-note-ms` override. The ByteDance rows above
are historical. Keep audio, reference MIDI, model weights and generated reports local.

The CLI reports metrics from the second provider run. A fresh invocation times the
first and second calls to the provider, including any model loading and MIDI export
inside those calls. Peak RSS is the process-wide high-water mark across both runs.
The report includes both input SHA-256 hashes, model provenance and any checkpoint
digest supplied by the provider. Transkun reports the verified packaged checkpoint
digest. Basic Pitch reports the checkpoint path and installed package version.

CC64 counts include events on pitched tracks. Pedal scoring considers complete
down/up intervals, uses the same onset and offset tolerances as note scoring, and
returns null when the reference has no complete intervals. Check the reported note-end
semantics before comparing offset scores. Synthetic tones can exercise the CLI with
known timing and pitch. Use independently labeled piano recordings for accuracy
comparisons.

With pytest installed in the benchmark environment, run the authored MIDI checks with
`python -m pytest -q backend/tests/test_piano_benchmark.py` from the repository root.
