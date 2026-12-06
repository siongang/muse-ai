# Tech Debt and Known Issues

Tags:

- `[blocking]` must be fixed before calling the backend stable
- `[important]` should be fixed in the next cycle
- `[low]` is real but not urgent

---

## Architecture Debt

### [blocking] Fresh environments need a complete database bootstrap

The current Alembic revisions assume older core tables already exist. On a fresh SQLite file,
`alembic upgrade head` reports success but creates only `artifacts` and `alembic_version`.
API startup also attempts `create_all`, which can hide a missing migration baseline.

**Fix:** establish a fresh database bootstrap and preserve the upgrade path for existing databases.
Validate both on PostgreSQL before staging. Run production migrations as a release step.

### [important] Capability discovery still needs richer client-facing schema metadata

Jobs now validate capability params at API creation time, and capability discovery exposes the
accepted param names and basic JSON types. What still remains is richer metadata such as enums,
value ranges, and better per-field descriptions for more dynamic clients.

**Fix:** expand capability discovery from "accepted params" into a fuller client-consumable contract.

### [important] Frontend and non-agent clients still need API migration work

The backend is now artifact-first, but client code may still assume older upload or job request
shapes.

**Fix:** document and execute the frontend/API consumer migration.

---

## Model Reliability Debt

### [important] MIDI reliability presentation still needs product policy

Basic Pitch currently stores note amplitude in the confidence field. It has not been
validated as a reliability score.

**Fix:** leave confidence unset when a provider has no documented reliability estimate.
Decide how the frontend and agent should present uncertainty once reliable scores exist.

### [important] Basic Pitch minimum note length uses the wrong unit

The capability accepts seconds. The provider passes that value to Basic Pitch, whose
[inference API](https://github.com/spotify/basic-pitch/blob/main/basic_pitch/inference.py)
expects milliseconds.

**Fix:** convert at the provider boundary and verify it before benchmarking.

### [low] Stem confidence remains heuristic when present

Demucs does not expose a true confidence score.

**Fix:** either keep it null by default or clearly document any heuristic used.

---

## Infrastructure Debt

### [blocking] Jobs can get stuck or publish results twice after queue failures

Job creation commits before publishing to Celery. When publishing raises, the API logs the error
and can return a job still marked queued. The dispatcher starts jobs without an atomic claim or a
completed-job guard, while the worker is configured for late acknowledgements and redelivery.

**Fix:** make enqueue failures recoverable, claim work atomically, and make artifact publication
idempotent per job. Test a broker outage, duplicate delivery, and worker restart.

### [important] A queued job can pick up a changed model default

The API resolves a default provider for validation, but does not save it in the job's params
when the caller leaves it unspecified. The worker resolves the default again when it runs.

**Fix:** persist the effective provider in the job and record the actual model and checkpoint
version on its artifacts.

### [blocking] Public uploads need access controls and durable storage

Projects group data, and the current API has no per-user ownership checks. A legacy download
route can also read files by their relative path under the storage root. Uploads and results
currently rely on API and worker processes seeing the same local directory.

**Fix:** keep staging access-restricted, verify the hosted API and worker use durable shared
storage, and enforce ownership on each public upload, job, and download path.

### [important] Integration coverage is still thin

The new architecture needs end-to-end tests for the real path:

- upload
- source artifact creation
- job creation
- worker dispatch
- output artifact persistence
- capability/provider discovery

The current suite now runs locally and covers the core path, but the overall breadth is still
narrow for a backend that is becoming the primary product surface.

### [low] SQLite default is still permissive

Good enough for local development, risky as an accidental production default.

### [low] Artifact retention and cleanup are not defined

Artifacts accumulate indefinitely without lifecycle management.
