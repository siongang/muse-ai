# API and processing guide

Scope after workspace separation: descriptions of the mixed working tree and piano/optional-provider prototype below are historical evidence from the preserved local recovery checkout. They do not establish those changes on main or in the isolated engine PR. See [current execution order and worktree ownership](PLAN.md#current-execution-order-and-worktree-ownership); source code and Linear remain authoritative for current availability.

Current code owns exact fields through FastAPI OpenAPI, app/schemas, app/capabilities and app/artifacts/schemas.py. This guide consolidates former schema, workflow and frontend migration documents. [Component contracts](COMPONENTS.md) describe planned consumers.

## Create and reopen a recording

On a private host, POST a multipart `file` to `/api/recordings/source-audio` or the existing authorized video ID payload to `/api/recordings/youtube-audio`. Supply a random UUID in `Idempotency-Key` and optionally a `title` query parameter (255 characters maximum). Conversion precedes the transaction that inserts the project and source artifact. HTTP 201 returns the source receipt with both IDs. Analysis is optional.

Reuse the key on retry. While the project exists, the same filename and bytes or same video ID return the original receipt and retain the first saved title. A different source returns 409. A new import uses a fresh key. This key covers the first recording only. For a multitrack project, send a different optional UUID in `Idempotency-Key` for each subsequent `POST /api/projects/{project_id}/artifacts/source-audio`. Reusing a track key with the same filename and bytes returns that artifact. Different content returns 409. A blank `POST /api/projects` can also supply its own key. The first project created for that key wins. Without a key these two endpoints retain their original create-on-each-request behavior.

`GET /api/projects` includes a nullable `original` object with `artifact_id`, `filename` and `duration` in seconds. A project created through the recordings API with exactly one original and no mixer snapshot opens in Practice. Blank, legacy and multi-source projects open in the project editor. Deploy the API before the Studio frontend. No database migration is required.

If a multitrack import stops before its first tree save, `GET /api/projects/{project_id}/tree` reconstructs the original and any additional tracks saved with import keys. This read does not persist a snapshot. A saved tree, including an intentionally empty one, always takes precedence.

`GET /api/recordings?offset=0&limit=25` lists original audio artifacts newest first (maximum 100 per page). The private host has a shared library. Require project authorization before public access. Open `/workspace?recording=<project UUID>&original=<artifact UUID>` without a job. Existing Study links still select an exact job and result. Browser history of transcriptions remains local.

## Upload and results

1. Create or select an existing project with the project API.
2. POST /api/projects/{project_id}/artifacts/source-audio with multipart file. Read artifact_id and media metadata. Current upload conversion runs synchronously and produces canonical WAV while retaining original-path metadata.
3. POST /api/projects/{project_id}/jobs with capability and input.input_artifact_id, plus optional validated params. The submission service saves the effective provider key in params so a worker with a different default cannot silently substitute another model.
4. Poll GET /api/projects/{project_id}/jobs/{job_id}. Successful output.artifact_ids identifies durable results.
5. Resolve GET /api/projects/{project_id}/artifacts/{artifact_id}, then its scoped download URL. List artifacts through the project artifact endpoint. Waveform requests use the artifact route.

Set `MUSICAI_MAX_UPLOAD_MIB=50` before starting the private piano API. The source file may equal this limit. Larger files return HTTP 413. Multipart framing counts toward the separate gateway request limit. Other deployments default to 500 MiB. Values outside 1–500 or non-integer settings prevent startup.

The source-audio endpoint accepts audio-only WebM files uploaded with a `.webm` extension. The WebM stream check has a 10-second timeout. Conversion has a 60-second timeout and accepts up to 30 minutes of decoded audio, including WAV files and compressed files without a declared duration. Invalid audio, recordings over the duration limit, and timeouts return HTTP 422 with a reason. Failed conversions remove the uploaded and temporary files and create no artifact.

```json
{
  "capability": "midi_transcription",
  "input": {"input_artifact_id": "source-artifact-uuid"},
  "params": {"provider_key": "transkun_v2"}
}
```

The example requires the [Transkun piano runtime](../backend/README.md#transkun-for-solo-piano). Check `GET /api/capabilities/midi_transcription/providers` for availability on the API host and install the same model on the worker. Omit `provider_key` to use the deployment default. Check the downloaded artifact's metadata for the model used on previous runs. See the [provider settings](CAPABILITIES.md) for supported controls.

Submission verifies that the artifact belongs to the project and has the required audio type. Stem separation takes an `audio_file`. MIDI transcription takes an `audio_file` or `stem_audio`. An unknown provider key returns 400, a known provider with missing runtime components returns 503, and an invalid parameter or artifact type returns 422. These failures create no job. If publication to the broker raises an error, the response is still 201 with a durable job ID. A job that no worker has claimed is marked failed with a queue error. Once the broker is available, submit again with the same source and params to create a new job.

### DuET bar timing

With [local evaluation enabled](../backend/README.md#duet-for-local-bar-timing-evaluation), a successful Transkun job queues a separate DuET job from its committed MIDI. Submit the same operation manually for an existing generated MIDI or to retry it.

```json
{
  "capability": "bar_timing",
  "input": {"input_artifact_id": "generated-midi-artifact-uuid"},
  "params": {"provider_key": "duet"}
}
```

The input must be a generated `midi_file` in the same project. Submit against an existing MIDI result to reuse that performance. Use `GET /api/projects/{project_id}/jobs?job_type=bar_timing&input_artifact_id={midi_id}` to find its jobs. The success result lists a `bar_map` artifact with the MIDI as parent. Find previous maps with the artifact list's `artifact_type=bar_map` and `parent_artifact_id` filters. The original MIDI remains available while DuET runs and after a failure.

The version 1 payload contains estimated complete intervals in performance seconds. A pickup can have measure number 0, and numbers can have gaps when an interval has insufficient timing support. A completed analysis can contain an empty measure array. See the [capability contract](CAPABILITIES.md#bar_timing).

```json
{"schema_version": 1, "measures": [{"number": 1, "start": 0.1, "end": 2.1, "meter": "4/4"}]}
```

### Authorized YouTube audio

`POST /api/projects/{project_id}/artifacts/youtube-audio` accepts JSON with a single `video_id` field. The string must contain exactly 11 ASCII letters, digits, underscores or hyphens. The API checks that the project exists before contacting YouTube. A successful request returns HTTP 201 and the same source-audio receipt as a file upload, with a sanitized filename derived from the video title. The source artifact records the video ID, display title and downloader in `metadata.extra`. Submit the usual transcription job with the returned artifact ID.

The endpoint returns HTTP 503 when disabled or its optional runtime is unavailable. Invalid request bodies and unreadable or unsupported audio return 422. Oversized audio returns 413 and a downloader timeout returns 504. Failed ingestion removes temporary downloads and incomplete durable files. Enable retrieval only in an authorized environment. See the [YouTube import setup](../backend/README.md#authorized-youtube-audio-import).

## Artifacts and lineage

An artifact has id, type, project, optional producing job, optional parent, relative storage path, size, metadata and creation time. Sources have no parent. Derived MIDI, notes and stems reference their actual input. Metadata holds duration/sample format where relevant and actual provider, package/checkpoint, params, processing time and optional confidence. Keep paths internal to adapters and storage, and prefer scoped download handles in client code. Original-path metadata is a compatibility detail.

MIDI jobs in the current working tree publish a MIDI file and versioned JSON notes even when no notes were detected. Notes carry stable result-local IDs, velocity and explicit key-release/pedal-extended/unknown endings. Do not interpret MIDI export tempo as an estimate. Retain prior CSV artifacts as historical outputs and provide deliberate re-transcription or compatibility handling. New notes do not rewrite old saved results.

## Worker path

Celery invokes `process_audio_job`, which atomically claims an eligible job and runs its capability handler. An isolated worker renews its 60-second database lease every 15 seconds. If the process dies, the next matching worker can recover the original job after expiry. An isolated worker also checks for missing deliveries on its provider queue. A terminal failure still requires explicit resubmission. Non-isolated development workers retain the configured hard task limit plus two minutes. A duplicate delivery checks back while a claim is active. An expired claim can be replaced on redelivery, including a legacy running row with no lease. A succeeded job returns its existing artifact IDs before resolving a provider.

Each job can start up to four attempts. Connection and timeout errors, database operational errors, and the soft worker time limit allow another delivery. Invalid inputs, unavailable providers, and other deterministic errors fail the job. Retries use the same job identity and pinned provider.

Providers write to private attempt paths. The worker moves the registered files into an attempt-specific result directory and commits all artifact rows together with job success while holding the claim fence. Only registered files from that directory are downloadable. A worker killed before the database commit can leave private scratch files or unregistered result files. A worker killed after commit returns the same result on redelivery. Keep shared storage and workers on the same durable volume. Stop old workers and run Alembic to head before starting the new workers.

## Frontend migration still required

The original studio is only partially migrated. uploadProjectAudio now returns a legacy audio_id alias, listProjectAudio still uses /projects/{id}/audio, and metadata helpers cast artifact responses to the old type. Waveform/download calls have moved. Complete the adapter as one ticket before declaring the original studio compatible. Reuse its controls and graph while isolating old session/object-tree structures at the boundary.

The piano prototype has an independent /api adapter and opens project/job URLs. Extract its validated note decoding and result identity into the shared song adapter. A job is one analysis revision. A source can have several independent analyses. The player should open the original while these jobs run.

## Agent tools

See [agent integration](AGENT.md). separate_stems and convert_to_midi create jobs from input_artifact_id, and get_job_status reads results. The submission tools use the same service as HTTP and report the persisted job state. The agent routes remain disabled. Public access requires project authorization.

## Upcoming contracts

Beat maps, manual corrections, phrases, grooves and takes are planned in COMPONENTS.md and have separate Linear tickets. They are not implemented endpoints. Persist estimated results as immutable artifacts and mutable user annotations as revisioned records linked to those artifacts. Any generated audio/video file must be registered. Define deletion dependencies before exposing retained groove renders publicly.

## Access and operations

Project scoping currently checks container identity, not per-user ownership. The legacy /api/audio/files/{relative_path} route remains and must be disabled or authorized for public use. Browser range requests, correct media type, durable storage and deletion must be validated on deployment. Restricted staging is the initial deployment target used for planning. Public signup is a separate release gate.

### Private beta interest

For a private preview, run `alembic upgrade head` and set `MUSICAI_BETA_REQUESTS=1` on the API process. `POST /api/beta-requests` accepts a JSON object with a single `email` field. Valid requests and duplicates return an empty `202`. Invalid requests return a generic `422`. With the flag unset, the endpoint returns `404`.

The `beta_requests` table stores the normalized, lowercased address and first submission time. Collection is write-only over HTTP. A request grants no account or project access and sends no email.
