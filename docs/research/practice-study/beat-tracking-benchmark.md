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
