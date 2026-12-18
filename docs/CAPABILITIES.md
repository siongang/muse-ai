# Capability Definitions

Capabilities are stable contracts. Providers are replaceable implementations.

- Capability schemas live in `backend/app/capabilities/`
- Provider implementations live in `backend/app/providers/<capability>/`

The examples below describe the contract shape and operational meaning. The exact in-code
schemas may carry filesystem execution fields such as canonical input path and job output
directory because handlers translate artifact-based jobs into provider runtime inputs.

---

## `midi_transcription`

**Purpose:** Convert audio into MIDI plus note-event data.

**Pipeline input:** Source `audio_file` artifact for solo piano. The capability also accepts `stem_audio`.

**Typical output artifacts:** `midi_file`, `note_events`

**Contract**

```python
class MidiTranscriptionInput(BaseModel):
    audio_path: Path
    output_dir: Path
    onset_threshold: float = 0.5
    frame_threshold: float = 0.3
    minimum_note_length_seconds: float | None = None
    midi_tempo: int | None = None

class MidiTranscriptionOutput(BaseModel):
    midi_path: Path
    note_events: list[NoteEvent]
    note_count: int
    mean_confidence: float | None
    note_end_semantics: Literal["key_release", "pedal_extended", "unknown"]
    sustain: list[SustainEvent]
    confidence: float | None
    model_metadata: ModelMetadata
```

**Registered providers**

| Provider key | Model | Status | Notes |
|---|---|---|---|
| `basic_pitch_v2` | Basic Pitch 0.4.0 | registered, requires Basic Pitch | Default when the environment variable is unset, 50 ms minimum |
| `transkun_v2` | Transkun 2.0.1 | registered, requires the [piano runtime](../backend/README.md#transkun-for-solo-piano) | Solo piano on CPU, 15 ms minimum, key releases and CC64 sustain |

Set `MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2` in the API and worker to use Transkun by default. A client can also set `params.provider_key` on a job. With isolated workers enabled, discovery and submission use an expiring worker readiness lease and enqueue the pinned provider queue. The worker validates its model before advertising readiness. Local developer mode retains the module and packaged-file checks. The worker verifies the SHA-256 of `2.0.pt` before loading weights and records the digest, version, device, minimum note duration and export tempo on both artifacts. Missing or invalid weights never trigger automatic substitution.

Transkun uses fixed onset and frame settings. Omit the threshold parameters. Submission rejects values that differ from the fixed defaults with HTTP 422. Confidence stays null. The [initial comparison](PIANO_BENCHMARK.md) includes ByteDance, which remains an unregistered experiment.

**Notes**

- Solo piano recordings go directly to transcription. See the [component build plan](PLAN.md).
- Basic Pitch leaves confidence unset and uses note amplitude for MIDI velocity.
- Basic Pitch records the installed package version and bundled checkpoint. The MIDI tempo is an export setting, not a tempo estimate.
- Agent responses should mention confidence when present and avoid inventing it when absent

Successful MIDI jobs return a `midi_file` and a JSON `note_events` artifact, including when no notes
were found. The JSON uses schema version 1 with seconds relative to the recording, stable note IDs,
duration, note-ending semantics, and any sustain events. A player should extend a note using
CC64 only when the source declares key-release offsets.

Before publication, the handler revalidates provider output, parses the MIDI with `mido`, and rejects wrong-project sources or output paths outside the attempt directory. Note counts must match the events; times and durations are finite, intervals are positive, and result-local note IDs are unique. The persisted extent covers the source and all emitted note/pedal events. Distinct jobs keep distinct artifact IDs and paths. The worker publishes the required files and artifact rows through the same fenced attempt as the job status.

---

## `bar_timing`

**Purpose:** Estimate piano measure boundaries and meters on the original performance timeline.

**Pipeline input:** A project-generated `midi_file` artifact. The worker queues DuET separately after successfully publishing Transkun MIDI when local evaluation is enabled.

**Output:** A JSON `bar_map` artifact with `schema_version: 1` and `measures`. Each measure has `number`, `start`, `end`, and `meter`. Times are performance seconds. Numbers match DuET's printed measures, including number 0 for a pickup. The output includes only intervals whose endpoints both map inside the source performance. Numbers strictly increase and intervals may have gaps. Confidence is null.

**Provider:** `duet`, disabled by default and available only through the [local evaluation runtime](../backend/README.md#duet-for-local-bar-timing-evaluation). Metadata includes the DuET package and checkpoint version, checkpoint SHA-256, CPU device and processing time. A submitted bar job pins the provider. MIDI production and bar analysis have independent status and result artifacts.

---

## `stem_separation`

**Purpose:** Separate a mixed recording into isolated stems. This is an optional capability for mixed audio.

**Pipeline input:** Source `audio_file` artifact.

**Typical output artifacts:** `stem_audio`

**Contract**

```python
class StemSeparationInput(BaseModel):
    audio_path: Path
    output_dir: Path
    stems_requested: list[str] = ["vocals", "drums", "bass", "other"]

class StemSeparationOutput(BaseModel):
    stems: list[StemFile]
    sample_rate: int
    confidence: float | None
    model_metadata: ModelMetadata
```

**Registered providers**

| Provider key | Model | Status | Notes |
|---|---|---|---|
| `demucs_htdemucs` | Demucs htdemucs | working | Default provider |

**Notes**

- Intended primary input is the canonical WAV source artifact
- Confidence is optional; any Demucs confidence is heuristic, not model-native

---

## `chord_analysis`

**Purpose:** Detect chord events and musical labeling such as Roman numerals.

**Pipeline input:** `audio_file` artifact or derived artifact  
**Typical output artifacts:** `chord_map`

**Status:** stub  
**Registered providers:** none

**Behavior**

- Capability may exist in the registry
- Public API should return `501 Not Implemented` until a real provider is registered
- Agent tooling must return `{"status": "unavailable"}` instead of fabricating analysis

---

## `key_detection`

**Purpose:** Detect musical key from audio.

**Status:** planned, no provider registered

---

## `sheet_music_generation`

**Purpose:** Convert structured musical representations into sheet music outputs.

**Status:** planned, no provider registered

---

## `ModelMetadata`

All provider outputs include model metadata:

```python
class ModelMetadata(BaseModel):
    provider_key: str
    model_name: str
    model_version: str
    params_used: dict
    processing_time_seconds: float
```

This metadata is persisted into output artifact metadata so the system can explain what ran
without rerunning the model.

## Planned components and capabilities

These are backlog contracts, with no provider or endpoint implied by their presence here.

| Work | Proposed input/output | Execution |
|---|---|---|
| Beat tracking | Source audio to versioned beat/downbeat map with grouping and support gaps | New capability/provider/job after benchmark |
| Chord analysis | Selected note revision and context to candidates, bass/inversion and evidence | Finish stub contract before selecting a provider |
| Groove timing | Aligned stems and beat revision to per-voice attacks and residuals | Experiment before production integration |
| Video ingest | Original video to registered media and aligned canonical audio | Media service/background processing, no ML import needed |
| Phrases and groove library | Source ranges, result revisions and mix/settings | Scoped persistence/read services, artifact rows for generated files |

Playback, drawing keys/staff, metronome scheduling and layout are local components. Do not run jobs per UI tick. Exact new contracts follow [COMPONENTS.md](COMPONENTS.md) and the linked tickets in [the plan](planning/README.md).
