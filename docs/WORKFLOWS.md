# Processing Workflows

This document describes the intended end-to-end flows for the current backend.

---

## Workflow 1: Upload Audio

```
Client uploads audio
      │
      ▼
POST /projects/{id}/artifacts/source-audio
      │
      ├── save original file
      ├── convert to canonical WAV
      └── create source Artifact(type=audio_file, media metadata attached)
```

Outputs:

- `artifact_id` for all downstream processing flows

---

## Workflow 2: Piano MIDI Transcription

```
Client creates job
POST /projects/{id}/jobs
{ capability: "midi_transcription", input: { input_artifact_id: artifact_id }, params: { ...validated per capability } }
      │
      ▼
Celery task
      │
      ▼
JobDispatcher
      │
      ▼
midi_transcription handler
      │
      ▼
Basic Pitch provider
      │
      ▼
Create midi_file and, when notes exist, note_events CSV artifacts
      │
      ▼
Job output = artifact IDs
```

Notes:

- Use solo piano audio for the first iteration. See the [execution plan](PIANO_TRANSCRIPTION_PLAN.md).
- Preserve documented confidence estimates when a provider emits them.

---

## Workflow 3: Optional Stem Separation

Stem separation is available as a standalone capability for mixed audio. Solo piano transcription starts directly from the source audio artifact.

```
Client creates job
POST /projects/{id}/jobs
{ capability: "stem_separation", input: { input_artifact_id: source_id }, params: { ...validated per capability } }
      │
      ▼
Celery task
      │
      ▼
JobDispatcher
      │
      ▼
ProviderRegistry resolves default or requested provider
      │
      ▼
stem_separation handler
      │
      ▼
Demucs provider
      │
      ▼
Create stem_audio artifacts
      │
      ▼
Job output = artifact IDs
```

---

## Workflow 4: Agent-Initiated Processing

```
User talks to chat endpoint
      │
      ▼
Agent session holds primary uploaded-source context
      │
      ▼
Agent tool creates capability-backed job from input_artifact_id
      │
      ▼
Regular job system executes it
```

Rules:

- Agent tools must not call providers directly
- Agent tools should return job IDs immediately
- Agent tools should report unavailable capabilities honestly
- Agent tools should not invent confidence when the backend does not provide it

---

## Artifact Reuse

Artifact reuse and deduplication are desirable but not fully implemented yet.

Planned matching dimensions:

- `parent_artifact_id`
- `capability`
- `provider_key`
- normalized `params`
