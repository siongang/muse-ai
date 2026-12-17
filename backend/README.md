# Backend

FastAPI validates project requests, Celery runs processing jobs, and the database records source and output artifacts. See the [architecture](../docs/ARCHITECTURE.md) for layer boundaries.

## Transkun for solo piano

Use a dedicated Python 3.11 environment for both the API and the Celery worker. Install FFmpeg and ffprobe on the system. The [piano requirements](requirements-transkun.txt) install [Transkun 2.0.1](https://pypi.org/project/transkun/2.0.1/) with its bundled V2 checkpoint. They exclude Demucs and Basic Pitch. Keep workers with incompatible model environments on separate Redis databases.

From the repository root, create the environment and verify the upload and artifact path.

```bash
python3.11 -m venv backend/.venv-piano
source backend/.venv-piano/bin/activate
python -m pip install -r backend/requirements-transkun.txt
python -m pip check
PYTHONPATH=backend python backend/scripts/dev/smoke_note_artifacts.py --provider transkun_v2
```

The smoke test uses temporary storage and calls the task directly. Its synthetic tones may produce zero notes. Verify an actual piano recording with the API and worker before deployment.

For this installation, use the database, migration and startup steps below. Skip the full stack install. Activate the piano environment and export the following in **both** processes before starting them.

```bash
export MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2
```

New HTTP MIDI jobs save the provider selected at submission. Explicit [API requests](../docs/API.md#upload-and-results) override the deployment default. Without this setting, existing installations keep `basic_pitch_v2` as their default. To switch back, use an environment with Basic Pitch installed and unset the override. Finish queued Transkun jobs on a compatible worker first.

### Rehearse backup, restart and restore locally

From the repository root, use the piano environment above, PostgreSQL 17
binaries, and `redis-server`, `ffmpeg` and `ffprobe` on PATH. Run from a clean
checkout without `backend/.env`. Use a short, locally permitted solo-piano
recording with audible notes. Select the PostgreSQL 17 bin directory for your
system. On macOS with Homebrew, run:

```bash
python backend/scripts/dev/rehearse_piano_restore.py \
  --pg-bin "$(brew --prefix postgresql@17)/bin" \
  /absolute/path/to/local-piano-excerpt.mp3
```

The script creates private scratch space under `/tmp`. PostgreSQL uses a Unix
socket inside that directory, and its TCP listener is disabled. The API and
password-protected disposable Redis bind to loopback on ephemeral ports. The
script starts its own API and Celery worker using explicit scratch-only settings.

The rehearsal migrates a fresh database, submits a real Transkun job over HTTP,
and reads back the project, job, canonical WAV, MIDI and versioned note events.
After stopping the API and worker, it backs up PostgreSQL with `pg_dump` and
copies the complete media directory. It restarts the original stack, then takes
the old media path offline and restores into a fresh PostgreSQL cluster and a
new media root. Both readbacks must match the original IDs, lineage, provenance
and SHA-256 digests. Each phase also checks that a nonzero WAV offset returns
HTTP 206, the correct Content-Range, and the expected bytes.

Scratch data is removed after a successful run. Use `--timeout` for a longer CPU
job wait (600 seconds by default) or `--keep-failed-run` for private diagnosis.
Retained scratch includes the recording, generated media, database, and logs
with local paths and IDs. Keep it local and delete it when diagnosis is complete.

The local PostgreSQL 17.12 rehearsal completed with a real 18-second recording
and read back 223 note events. The rehearsal covers backup of a quiescent
completed job and HTTP byte-range serving. In-flight recovery, browser playback,
hosted operations, and model accuracy need separate verification.

## Run locally

You need a Python version supported by the model runtime, FFmpeg on your PATH, and a running Redis instance. The [requirements file](requirements.txt) describes the PyTorch and Demucs setup for the full backend.

From `backend/`:

```bash
python3 -m venv venv
source venv/bin/activate
# Follow the runtime notes in requirements.txt before installing the full stack.
pip install -r requirements.txt
cp -n .env.example .env
```

Set `DATABASE_URL` in `.env` to your database. For local SQLite use `sqlite:///./test.db`. Use the same database, storage root, and Redis configuration for the API and worker. Keep the worker in the same directory for relative database and storage paths.

From `backend/`, with the virtual environment active, migrate the database before starting the API or worker:

```bash
alembic -c ../alembic.ini upgrade head
alembic -c ../alembic.ini current
```

`DATABASE_URL` in the shell takes precedence over `backend/.env`. Keep relative SQLite paths relative to `backend/` for all three processes, or use an absolute SQLite URL. Run the same migration command once per deployment before starting the updated API and workers.

For an existing database, back up its database and media files and test the upgrade on a copy first. Alembic can adopt the artifact-first schema previously created on API startup, and databases already on a recorded revision can upgrade directly. If the retired `audio` table still holds rows, the upgrade stops and preserves them. Recover those recordings into the artifact-first schema on the copy and verify their files and references before retiring the legacy table. Restore the backup if you need to roll back a failed deployment.

Start the API:

```bash
uvicorn app.main:app --reload
```

Start the worker in a second terminal. Source the local environment file if these variables are not already exported. For local development, the `solo` pool runs one job at a time.

```bash
set -a
source .env
set +a
celery -A app.celery_app worker --loglevel=info --pool=solo
```

`STORAGE_ROOT` defaults to `backend/tmp`. Agent chat is currently disabled.

## API and tests

Use [Swagger UI](http://localhost:8000/api/docs) for live routes and schemas, or the [processing workflows](../docs/API.md) for the sequence of calls. The [health endpoint](http://localhost:8000/api/health) checks that the API responds.

From the repository root, run `backend/venv/bin/python -m pytest -q`. The fast-test dependencies are in `backend/requirements-test.txt`. To run the same migration checks on PostgreSQL, set `MUSICAI_TEST_POSTGRES_URL` to a test database whose role can create and drop disposable schemas.
