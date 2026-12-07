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
| `basic_pitch_v2` | Basic Pitch | working | Default provider |

**Notes**

- Solo piano recordings go directly to transcription. See the [execution plan](PIANO_TRANSCRIPTION_PLAN.md).
- Per-note confidence should be preserved in the `note_events` output
- Agent responses should mention confidence when present and avoid inventing it when absent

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


## MIDI note artifact version 1

Successful transcription publishes both a readable MIDI file and JSON note_events, including a valid empty result. The JSON has schema_version 1, duration_seconds, note_end_semantics, notes and sustain. Notes have result-local unique IDs, MIDI pitch/velocity, finite nonnegative start_time and later end_time, and optional confidence. Sustain events carry finite nonnegative time and CC64 value. Duration covers the source and all emitted events. Consumers must inspect format/schema metadata: older note_events artifacts may be CSV and are not rewritten.

The handler revalidates provider output, parses the MIDI with mido and rejects wrong-project sources or paths outside the job directory before publication. Output artifact rows retain source parent, producing job, project and actual model metadata; job.output contains artifact IDs. A new job preserves prior outputs. Atomic duplicate-worker publication and queue/submission parity remain separate reliability work.

Basic Pitch 0.4.0 expects minimum note length in milliseconds; the adapter converts from the seconds contract and uses 50ms when unspecified. MIDI tempo defaults to 120 for export and is not detected tempo. Basic Pitch amplitudes become velocity, with confidence left null. The installed package version, checkpoint, actual thresholds and export tempo are recorded.

End semantics are key_release, pedal_extended or unknown. Extend notes using CC64 only for key_release data. The first notation view remains pitches at the playhead; no full score or harmonic analysis is implied.

Fast tests use fake providers plus authored readable MIDI. To exercise the actual installed Basic Pitch model and FFmpeg separately, run from the repository root with the runtime environment installed: `PYTHONPATH=backend backend/venv/bin/python backend/scripts/dev/smoke_note_artifacts.py --output /tmp/musicai-note-smoke.json`. It uses isolated SQLite/media and original authored tones, replacing broker enqueue only. This checks pipeline readback and provenance, not note accuracy.
