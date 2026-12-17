# Beat and downbeat benchmark

This [MUS-35](https://linear.app/music-ai-platform/issue/MUS-35/compare-beat-and-downbeat-providers-on-an-annotated-corpus) run compares Beat This peak decoding, madmom's constrained decoder on the same model activations, and a constant grid seeded with two reference beat timestamps, the first reference downbeat and the available meter. The seeded grid approximates a very accurate manual setup. It has access to reference information and sets an upper baseline for steady recordings.

## Recorded excerpts

The corpus is 23 GuitarSet comping recordings designated for validation by the released Beat This fold-0 split, plus 23 corresponding solo performances. The checkpoint excludes these comping tracks from weight training. This is a published validation fold with paired performers and progressions. All excerpts are acoustic guitar. GuitarSet provides a timed backing grid, which accounts for the seeded constant baseline scoring 1.000 in this sample. [GuitarSet v1.1.0, Xi et al., CC BY 4.0](https://zenodo.org/records/3371780) · [Beat This split](https://github.com/CPJKU/beat_this_annotations/blob/fd9fcc0896cb78730bae735102c8753ef3a3badd/guitarset/8-folds.split)

F1 is the mean of per-excerpt scores using one-to-one matching within ±70 ms. A correct four-bar window contains five consecutive downbeats matched to five consecutive detections. The phase column counts excerpts where the first reference downbeat went unmatched. Half/double is an estimate based on the ratio of median pulse intervals.

| Decoder | Beat F1 | Downbeat F1 | Comping downbeat F1 | Solo downbeat F1 | Correct four-bar windows | First downbeat missed | Half/double |
|---|---:|---:|---:|---:|---:|---:|---:|
| Peak | .766 | .604 | .838 | .370 | 188/488 | 14/46 | 8/46 |
| Constrained 3/4 or 4/4 | .772 | .576 | .839 | .312 | 218/488 | 20/46 | 11/46 |
| Reference-seeded constant grid | 1.000 | 1.000 | 1.000 | 1.000 | 488/488 | 0/46 | 0/46 |

For peak decoding, the median of per-excerpt signed beat errors was +6.8 ms and the median of per-excerpt p95 absolute beat errors was 35.2 ms. For downbeats those figures were +4.8 and 31.5 ms. The constrained decoder measured +4.5 and 36.3 ms for beats and +5.0 and 29.4 ms for downbeats. Timing summaries describe matched detections only.

On an Apple M5 using one PyTorch CPU thread, median warm elapsed time on GuitarSet was 0.67 seconds per excerpt, including both decoders. Model setup measured 1.00 second. Whole-process peak RSS, including Python and both decoders, was about 1.24 GiB.

## Authored stress cases

The reproducible fixtures include 24 eight-bar excerpts across steady pulse, swing, rubato, compound subdivision, pickup and sparse attacks, plus one 196-second rubato example. Peak versus constrained downbeat F1 on that long example was .188 versus .065. The final minute scored .247 versus .030. Neither decoder produced a correct four-bar window in the long example. With the small0 checkpoint, the combined model and decoder pass took 3.73 seconds on this fixture and the process peaked at 1.13 GiB.

Keep both decoders as candidates. The constrained decoder recovered more four-bar windows across GuitarSet, while missing more first downbeats and giving worse downbeat F1 on solos. Broader authorized recordings, especially expressive piano, compound-meter performances and real tempo changes, are still needed. Compare alternate pulses and time musicians correcting four bars before using automatic bar snapping as a default.

The Beat This maintainers release both the code and the weights under MIT and separately document restrictions in parts of the source training corpus. Madmom's source code uses BSD-2-Clause and its separately distributed model assets have different terms. This run uses the dynamic Bayesian decoder over Beat This activations. No madmom model asset was used. [Beat This code and model license](https://github.com/CPJKU/beat_this#license) · [madmom license](https://github.com/CPJKU/madmom/blob/main/LICENSE)

## Reproduce

Use a dedicated Python 3.11 environment. Install the optional packages separately from the backend service environment. The recorded run used PyTorch and torchaudio 2.9.1 and NumPy 1.26.4.

```sh
python3.11 -m venv /tmp/musicai-beats
source /tmp/musicai-beats/bin/activate
pip install 'numpy==1.26.4' 'torch==2.9.1' 'torchaudio==2.9.1' 'soundfile==0.12.1' \
  'pydantic==2.12.5' 'mido==1.3.3' 'scipy==1.17.1' 'Cython==0.29.37' \
  'beat-this @ git+https://github.com/CPJKU/beat_this.git@b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c'
pip install --no-build-isolation --no-deps \
  'madmom @ git+https://github.com/CPJKU/madmom.git@27f032e8947204902c675e5e341a3faf5dc86dae'
```

Madmom compiles native extensions. The host's macOS 27 SDK and linker were incompatible, so the recorded run built the extensions with the installed macOS 15.4 SDK. Omit `--dbn` to run peak decoding independently.

Use `small0.ckpt` for the authored fixtures and `fold0.ckpt` for GuitarSet. The upstream [checkpoint links](https://github.com/CPJKU/beat_this#available-models) are public. The verified SHA-256 values were `6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b` and `f5c6b6726179e20710e4be6a0fba4018f6cbc89f32f9c0dfd15072cb047578ad` respectively.

Download `audio_mono-mic.zip` and `annotation.zip` from the GuitarSet release, and obtain `guitarset/8-folds.split` from the linked Beat This split. From the repository root:

```sh
python backend/scripts/dev/prepare_guitarset_beat_manifest.py audio_mono-mic.zip \
  annotation.zip 8-folds.split /tmp/musicai-guitarset-fold0
PYTHONPATH=backend python backend/scripts/dev/benchmark_beat_tracking.py \
  --checkpoint fold0.ckpt --dbn --manifest /tmp/musicai-guitarset-fold0/manifest.json \
  --output /tmp/musicai-guitarset-beats.json
PYTHONPATH=backend python backend/scripts/dev/benchmark_beat_tracking.py \
  --checkpoint small0.ckpt --dbn --output /tmp/musicai-authored-beats.json
```

A custom manifest can provide authorized PCM16 WAV paths relative to the manifest, trial IDs and categories, sorted beat and downbeat arrays in source seconds, and optional alternate grids. Specify `pulses_per_bar` for excerpts where the seeded constant baseline applies. The benchmark reads local audio and writes a report. It does not register a production capability or copy checkpoints or recordings into the repository.

## Solo piano and dense beat markers

[MUS-68](https://linear.app/music-ai-platform/issue/MUS-68) adds 10 synthesized solo-piano phrases: two tempos each for steady, rubato, compound subdivision, pickup and sparse attacks. A deterministic renderer produces damped, slightly inharmonic tones from score events. The reference for pickups starts at the first full bar. The compound examples use two dotted-quarter pulses per bar.

Beat This peak decoding is evaluated raw and with a conservative filter. The filter looks for intervals below 65% of the preceding local period. It removes extras only when three intervals on each side support the same period within 18%, the burst endpoints span an integer number of pulses within 20% of a period, and observed markers support each reconstructed pulse within 18% of a period. It retains the observed timing of supported pulses and preserves downbeats. Each detected span records whether extras were removed or the evidence conflicts. These diagnostics are rules for review. Confidence remains uncalibrated. Legitimate fast playing is evaluated relative to its local period.

A separate decoder experiments with a musician-supplied first downbeat, period and meter. It searches Beat This activations for a path with pulse intervals between 75% and 130% of the supplied period, then counts bars using the supplied meter. The scorer seeds this decoder and the constant grid with exact reference inputs. The table excludes the supplied first downbeat and any prediction within its tolerance. Pre-anchor detections and full scores are available in the JSON, along with each method's timestamps.

| Method | Beat F1 | Downbeat F1 | Four-bar windows | Rubato beat F1 | Rubato downbeat F1 |
|---|---:|---:|---:|---:|---:|
| Peak | .870 | .700 | 12/30 | .837 | .603 |
| Peak with burst stabilization | .871 | .700 | 12/30 | .845 | .603 |
| Reference-seeded constant grid | .846 | .773 | 24/30 | .270 | .000 |
| Reference-seeded guided decoder | .967 | .929 | 27/30 | .835 | .643 |

Across these phrases, peak stabilization found four spans, removed one false marker and left three spans for review. No model-generated burst as dense as the reported failure occurred. A regression injects eight extras between two endpoints one second apart. The filter removes all eight extras and preserves all three intended pulses, including the interior pulse. Other regressions preserve a steady five-pulse-per-second grid, gradual rubato, an abrupt tempo change, and a burst in which a downbeat conflicts with the inferred pulse.

The filter can miss clusters near a recording boundary or with unstable surrounding pulse. A brief intentional acceleration that rejoins the original pulse can look like duplicate markers. The authored audio and manually seeded experiment leave real piano accuracy, score ambiguity, user correction time and the origin of the reported markers open. The offline comparison preserves the raw estimate for inspection.

The measured run used Beat This 1.1.0 with the upstream `final0.ckpt` and SHA-256 `8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331`. On Apple Silicon, model load took 0.85 s and the median warm inference and model decoding time was 0.34 s per excerpt. Peak process RSS was 552 MiB. Using the dedicated environment above, with madmom optional:

```sh
PYTHONPATH=backend python backend/scripts/dev/benchmark_beat_tracking.py \
  --piano --checkpoint final0.ckpt --output /tmp/musicai-piano-beats.json
```

### Saved listening lab timestamps

From the repository root, use the benchmark environment to evaluate a saved analysis response:

```sh
PYTHONPATH=backend python -m backend.scripts.dev.recover_beat_grid \
  analysis.json --output /tmp/recovered-beat-grid.json
```

The input object contains `beats`, `downbeats` and positive `duration` in source seconds. The command sorts the timestamp arrays, deduplicates them, and drops invalid or out-of-range entries. It reports the resulting grid under `raw`. In `recovered`, each downbeat within 70 ms of an existing beat accents that beat and protects it from removal. Unmatched downbeats remain available for review in `unmatched_downbeats`. For playback, schedule one click per `recovered.beats` entry and accent entries that appear in `recovered.downbeats`. Python callers can use `recover_timestamp_grid(grid)` to obtain the same object.

Click density uses inclusive one-second windows beginning at each scheduled click. The report counts windows containing at least five clicks and gives the peak count. Windows can overlap, so the total across outputs describes dense placements and does not count distinct incidents. The three series reconstruct the lab's scheduler, use just the detector's beat timestamps, and use the stabilized grid with aligned accents.

The saved lab sample contains nine successful outputs across three inputs and three configurations (Beat This peak, Beat This DBN and PM2S). BeatNet returned three detection errors, excluded from these counts. All four dense windows came from the peak output on the 18-second piano excerpt. The original scheduler, beat-only grid and stabilized grid each had 55 total clicks on that excerpt, with a peak of five in one second and four dense windows. The recovered grid preserved the passage around 11.4–13.1 seconds because the nearby intervals did not establish a consistent pulse. The detector beat array itself contains the dense windows, including intervals of 80 and 100 ms. Accent scheduling did not account for these windows in the saved sample. Across all nine outputs, every downbeat was within 70 ms of an existing beat and click counts were unchanged. This timestamp evaluation measures density and whether the filter can justify an edit. It has no independently annotated grid for the lab recordings.

### Companion decoder recovery

Use `--companion` with a decoded beat grid from the same audio to try resolving close pairs that peak-only stabilization leaves in place:

```sh
PYTHONPATH=backend python -m backend.scripts.dev.recover_beat_grid \
  peak.json --companion dbn.json --output /tmp/recovered-beat-grid.json
```

This pass checks isolated pairs at most 125 ms apart. Both markers must be near the same companion pulse and the two surrounding companion pulses on either side must agree with the raw grid. The closer raw timestamp is kept only when the preference is at least 15 ms and removal preserves the aligned downbeat. The report records companion decisions in `companion_stabilization`. The Python equivalent is `recover_timestamp_grid(peak, companion=dbn)`.

With the saved DBN output as the companion for the 18-second piano excerpt, the recovered grid has 53 clicks, a peak of four in a second, and zero windows with at least five clicks. The pass removed one timestamp from each of the two close pairs and preserved all 13 accents. The result uses existing raw timestamps. The DBN and peak outputs share model activations, so the companion supplies a distinct decoding constraint and no independent annotation. An authored fast steady five-Hz grid, a sustained tempo change and gradual rubato are covered by regressions. The pass leaves longer runs of close intervals intact and depends on agreement between the surrounding grids.

### Cluster consensus on saved grids

Pass `--consensus` alongside `--companion dbn.json` to review overlapping dense windows from the raw peak grid. In Python, use `recover_timestamp_grid(peak, companion=dbn, consensus=True)`. Inputs and outputs use source seconds. The report retains the raw grid and the ordinary recovery result as `consensus.baseline_recovered`. Its `recovered` field contains the independent consensus candidate. The default command and report are unchanged.

The candidate pass groups overlapping one-second windows containing at least five raw beats. It requires two shared pulse anchors on either side and checks the local spacing of companion pulses. It chooses at most one existing raw timestamp per companion pulse and removes competing detections only between supported pulses. It preserves near ties, steady fast runs and repeated even subdivisions. An accent can be suppressed only when both sides have shared accent anchors and the companion has no accent close to that detection. Each review reports removed beats, suppressed aligned accents and retained ambiguous detections or a reason the span was skipped. The comparison metrics include raw, ordinary recovery and consensus click density.

The peak and DBN decodes share model activations. Their local agreement is a heuristic for review, and density is a diagnostic without annotated truth. Phase errors shared by both decoders, isolated subdivisions, abrupt tempo changes and missing pulses can leave ambiguous or incorrect timing. The pass never inserts a beat or accent from the companion.
