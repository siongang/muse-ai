# Architecture

Scope after workspace separation: descriptions of the mixed working tree and piano/optional-provider prototype below are historical evidence from the preserved local recovery checkout. They do not establish those changes on main or in the isolated engine PR. See [current execution order and worktree ownership](PLAN.md#current-execution-order-and-worktree-ownership); source code and Linear remain authoritative for current availability.

> Last updated: 2026-12-06
> See `docs/dev-journal/` for decision history.

## System Overview

```
User / Frontend
      │ HTTP
      ▼
FastAPI API Layer
      │
      ├── Agent Layer
      │
      └── Job Creation / Query
              │
              ▼
        Celery Task Queue
              │
              ▼
        Job Dispatcher
              │
              ▼
   Capability Registry + Provider Registry
              │
              ▼
          Provider
              │
              ▼
    Artifact Store + Database
```

The API, worker, and frontend share capability and artifact contracts. Model-specific
code lives inside providers, so the piano workspace can consume transcription results
regardless of the model used.

## Local interaction and background processing

```mermaid
flowchart LR
    Controls[Workspace controls] --> Transport[Local transport and audio clock]
    Transport --> Graph[Audio mix, notes and click]
    Transport --> Views[Tracks, note views and video]
    Adapter[API and artifact adapter] --> Transport
    Adapter --> Services[FastAPI services]
    Services --> Queue[Celery queue]
    Queue --> Handler[Handler and provider]
    Handler --> Artifacts[(Database and media artifacts)]
    Artifacts --> Adapter
```

The diagram describes the target component boundary. Current studio and piano transports
still need consolidation. Controls never wait for inference to schedule a local gesture.

## Current implementation and target components

The existing studio uses track sessions and object-tree snapshots with a Web Audio graph,
clock and scheduler. The uncommitted piano route reads selected transcription artifacts,
imports local MIDI and uses a second transport. Those are current paths, not the target
page composition. The existing stems studio is the functional integration host; its visual language is under component-by-component review in DESIGN.md.

The target is independently testable playback, tracks, note views, rhythm, video and
passage inspection sharing one source timeline and transport. API fetching and artifact
decoding stay in adapters. Existing mixer/session types stay at that edge. Displaying notes
must not require creating a mixer snapshot. A song initially adapts Project plus a source
artifact, with independently selected result revisions. Keep source identity separate from
a selected analysis job. Components mount in a fixture host before final navigation or
panel arrangement is selected. Practice and Study presets remain optional.

The first staff view shows pitches at the playhead. Full score engraving, multi-instrument
transcription and live capture need separate contracts and quality evaluation. Solo piano
can transcribe directly. Existing separation is available for practicing mixed recordings.

Playback, mixing, note scheduling, click and gestures execute on the user's device. Current
processing executes in server workers. Future local processing can implement the same
capability and artifact contracts without requiring a native rewrite now. Web and desktop
must not be assumed to have identical media capabilities.

See [component contracts](COMPONENTS.md), [build plan](PLAN.md), [design](DESIGN.md) and
[current implementation gaps](CHANGE_REVIEW.md).

## Boundaries for Product Changes

- **Frontend:** Keep fetching, API types, and artifact decoding at the workspace
  adapter edge. The player and roll receive notes, duration, and transport state. A layout
  change, direct MIDI import, or a second renderer can reuse that data. Keep the job status
  and durable result identity separate from playback, zoom, and selection.
- **Backend:** Resolve the model when creating a job and record what actually ran in its
  artifacts. Use versioned note-event payloads as the input for analysis and retain the
  original result when a model is rerun. The data contract stays independent of the model,
  renderer, and view. Scope every job and artifact to its project.
- **Hosting:** Keep Next.js, FastAPI, and Celery in the same repository and run each as its
  own process. The API and worker share a database, broker, and durable media storage.
  Keep scratch files used by the worker separate from published artifacts. Start with
  a persistent shared volume if both processes run on one host. Use an object store or
  shared filesystem when splitting them across hosts. Run Alembic before starting the API
  and workers, using the same database URL for all three processes.

### Isolated CPU runtime and durable media

Portable deployments set `MUSICAI_ISOLATED_WORKERS=1`. The API resolves and persists the
provider key in the shared submission service and sends the job ID to
`provider.<provider_key>`. A worker validates its selected model before subscribing and
publishes an expiring readiness lease through Redis. The API uses that lease for discovery
and job submission without installing model libraries. The existing single-process
developer runtime still uses local discovery and the default queue when isolation is unset.
Drain that old queue before starting an isolated release.

A worker's Redis readiness signal is separate from its PostgreSQL job lease.
During execution a dedicated thread renews the matching unexpired attempt
every 15 seconds. Each isolated worker checks for lost deliveries on its
own provider queue every 10 seconds. A missing message is replaced using
the original job ID. Only the dispatcher can claim an attempt or commit
its artifacts. See [job recovery](dev-journal/2026-12-17-job-recovery.md).

Artifact storage paths are root-relative durable keys. Filesystem deployments mount media
at the same location in both services. Object deployments select S3-compatible storage and
treat each service's storage root as private scratch. Workers materialize inputs inside their
attempt directory, validate outputs and publish unique attempt keys under the existing
database fence. Only the committed artifact rows expose successful results. The API proxies
media with byte-range reads in both modes. Database artifact IDs, source metadata and
provenance are independent of the storage location. See the portable deployment runbook for
configuration and migration procedures.

## Core Concepts

### Capabilities

A **capability** is a named contract for a music-processing operation. It is not a model.

- Examples: `stem_separation`, `midi_transcription`, `chord_analysis`
- Defined in `backend/app/capabilities/`
- Has typed `InputSchema` and `OutputSchema`
- May have zero, one, or many providers

Capabilities are the stable boundary that the API, jobs, and agent tools reason about.

### Providers

A **provider** is a concrete model adapter implementing one capability.

- Defined in `backend/app/providers/<capability>/`
- Implements `BaseProvider[InputSchema, OutputSchema]`
- Registered by `provider_key`
- Selected explicitly or via `DEFAULT_PROVIDERS`

Providers are the only layer allowed to import model libraries such as Demucs, Basic Pitch,
Torch, TensorFlow-backed libraries, or similar ML dependencies.

### Jobs

A **job** is an asynchronous request to execute a capability against an input artifact.

- Created by API endpoints or agent tools
- Executed by Celery workers
- Dispatched through `backend/app/jobs/dispatcher.py`
- Routed to a handler based on capability
- Produces output artifact IDs on success

Jobs are capability-backed, not model-backed. Swapping a model should not require changing
the API layer or job orchestration code.

### Artifacts

An **artifact** is the canonical pipeline data entity.

- Source audio uploads create `audio_file` artifacts
- Model outputs create typed artifacts such as `stem_audio`, `midi_file`, `note_events`
- Artifacts carry lineage via `parent_artifact_id`
- Artifacts carry model metadata and optional confidence data in JSON metadata

Artifacts are the source of truth for pipeline inputs and outputs.

## Canonical Audio Policy

The canonical processing input is WAV.

- Uploaded audio may be MP3, WAV, FLAC, etc.
- Upload flow converts input to a normalized WAV file
- Source `audio_file` artifacts point to the canonical WAV path when available
- Providers should process the canonical WAV artifact path

The original uploaded file may still be retained for download or UX purposes, but it should
not be treated as the primary execution input.

## Layer Rules

| Layer | May import | Must not import |
|---|---|---|
| API endpoints | Services, schemas | Provider implementations, model libraries |
| Services | DB models, helpers, lightweight capability/provider metadata | Provider implementations, model libraries |
| Job handlers | Providers via registry, services, artifacts | Model libraries directly |
| Providers | Model libraries, capability schemas | Services, DB models |
| Agent tools | Services, schemas, task enqueueing | Providers, model libraries |

Discovery and job submission read lightweight descriptors from the provider catalog.
The worker loads adapters listed in the same catalog through the execution registry.

## Runtime Flow

### Upload flow

1. User uploads audio through a project-scoped endpoint
2. Backend stores the original file
3. Backend converts it to canonical WAV
4. Backend writes a source `AUDIO_FILE` artifact for lineage and media metadata

### Processing flow

1. Client creates a job for a capability
2. Submission service validates the project, artifact and parameters, pins the provider, and enqueues the job
3. Celery worker receives the job
4. `JobDispatcher` atomically claims the job and resolves the provider
5. Handler prepares provider input and an attempt-specific scratch directory
6. Provider runs the model and the handler validates its outputs
7. The worker fences publication on the claim and commits artifact rows with job success

## Confidence Policy

Confidence is optional.

- If a model exposes a meaningful score, store it
- If a heuristic is used, it must be documented as heuristic
- If no trustworthy confidence exists, store `null`

The system must never fabricate certainty just to satisfy a schema.

Agent and API consumers should interpret missing confidence as "no reliability score was
provided by the model."

## API Shape

The public API is artifact-first.

Current direction:
- uploads return `artifact_id` as the primary processing handle
- jobs are created by capability
- jobs execute from `input_artifact_id`
- artifact and capability/provider discovery endpoints are first-class

## What Changes When You Swap a Model

Only these steps should be required:

1. Add a provider file under `backend/app/providers/{capability}/`
2. Add its descriptor to the provider catalog in `app/capabilities/provider_catalog.py`
3. Update `DEFAULT_PROVIDERS` if you want it to become default

The API, job dispatcher, handlers, and frontend contracts should remain unchanged.

## Architecture Decision Log

| Date | Decision | Rationale |
|---|---|---|
| 2026-03-24 | Provider abstraction layer | Model swaps must not affect orchestration |
| 2026-03-24 | Artifacts as first-class pipeline entities | Enables lineage, reuse, and agent visibility |
| 2026-03-24 | Capabilities separate from providers | Keeps contracts stable while models evolve |
| 2026-03-24 | Confidence optional | Some models expose no trustworthy score |
| 2026-03-24 | Canonical processing input is WAV | Keeps provider behavior predictable |
| 2026-12-06 | [Piano workspace reads transcription artifacts](dev-journal/2026-12-06-piano-study-workspace.md) | Lets the player and study views share the same timeline |

## Current decision

The [component-first studio decision](dev-journal/2026-12-06-component-foundations.md) supersedes the earlier separate piano workspace composition. API, provider and artifact boundaries remain. Alembic owns fresh provisioning and upgrades. HTTP and agent tools share the job submission service. Worker claims and publication are [fenced by attempt identity](dev-journal/2026-12-16-job-claims.md).
