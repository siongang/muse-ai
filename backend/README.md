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
checkout without `backend/.env`. Install `httpx` in the rehearsal Python
environment. Use a short, locally permitted solo-piano recording with audible
notes. Select the PostgreSQL 17 bin directory for your system. On macOS with
Homebrew, pass the private deployment Caddyfile from MUS-86.

```bash
python backend/scripts/dev/rehearse_piano_restore.py \
  --pg-bin "$(brew --prefix postgresql@17)/bin" \
  --caddy "$(command -v caddy)" --caddyfile /absolute/path/to/private/Caddyfile \
  /absolute/path/to/local-piano-excerpt.mp3
```

Use both Caddy flags to test the private deployment gateway with temporary tester
credentials, including anonymous denial for Study, API and legacy media routes.
Omit both flags for a direct API-only rehearsal.

The script creates private scratch space under `/tmp`. PostgreSQL uses a Unix
socket inside that directory, and its TCP listener is disabled. The API and
password-protected disposable Redis bind to loopback on ephemeral ports. The
script starts its own API and Celery worker using explicit scratch-only settings.

The rehearsal migrates a fresh database and submits a real Transkun job over HTTP
with the worker stopped. It confirms the job survives a restart of Redis with AOF
persistence, starts the worker, then reads back the project, job, canonical WAV,
MIDI and versioned note events. It reports elapsed time from queue confirmation,
sampled peak worker RSS and backup sizes.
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

For a planned backup or redeploy, stop accepting jobs, let active jobs finish,
and stop the worker and API before copying the media and dumping PostgreSQL.
Retain the dedicated Redis volume across deploys. Following a worker crash,
check Redis and the worker before resubmitting. A redelivered job with an active
claim retries while the lease remains active. If no delivery remains and the
original worker is confirmed stopped, submit a separate job for the same source
after inspecting the expired claim. Preserve the old job and any committed
artifacts as evidence. A queued broker restart is covered here. Forced
termination during inference needs a separate recovery drill.

On the December 16 local rehearsal, PostgreSQL 17.12, Redis 8.12.1 and
Caddy 2.10.2 served 50 notes with matching MIDI and note-event counts. The
durable queue held one job before and after the broker restart. A separate run
measured about 0.8 seconds from job creation to worker receipt and 7.4 seconds
for task execution, including model setup and artifact publication. The
automated runs sampled about 1.5 to 1.9 GiB peak worker RSS and wrote about
13 KiB of database dump and 4,946,605 bytes of media. Artifact and range readbacks matched
after the service restart and after restoration into a fresh database and media
root. This run used the piano-only Transkun environment on loopback. Hosted
staging and stem separation remain open.

## DuET for local bar timing evaluation

Enable DuET only for local noncommercial evaluation. The [published checkpoint](https://huggingface.co/Wayne42/DuET) is CC BY-NC 4.0. Install the [DuET source revision](https://github.com/wei-zeng98/DuET/tree/ba5a21466fba4c70c60e851cff65ae47c96de963) in a separate Python 3.11 environment and keep the checkpoint outside the repository. The worker uses the CPU. The example installs the released library and downloads a pinned local checkpoint.

```bash
duet_eval_dir="$HOME/.local/share/musicai-duet"
python3.11 -m venv "$duet_eval_dir/venv"
"$duet_eval_dir/venv/bin/python" -m pip install \
  "git+https://github.com/wei-zeng98/DuET.git@ba5a21466fba4c70c60e851cff65ae47c96de963"
"$duet_eval_dir/venv/bin/hf" download Wayne42/DuET --revision 27e1ed4d66c5e36fdc656517317ffeb65e6fc58e \
  --local-dir "$duet_eval_dir/checkpoint" config.json model.safetensors LICENSE-MODEL

export MUSICAI_DUET_LOCAL_EVAL=1
export MUSICAI_DUET_PYTHON="$duet_eval_dir/venv/bin/python"
export MUSICAI_DUET_MODEL_DIR="$duet_eval_dir/checkpoint"
```

Set the three variables in both the API and worker. An existing isolated DuET environment or source checkout can set `MUSICAI_DUET_PYTHONPATH` to the absolute source and dependency directories, separated by the platform's Python path delimiter. Check `GET /api/capabilities/bar_timing/providers` before submitting a job. The API checks for runtime modules and bundle files without loading weights. The worker validates the bundle and its hashes during local inference.

With Transkun selected for the recording, the worker queues DuET after saving the MIDI and note events. The same worker can process both jobs. Run an [explicit bar timing job](../docs/API.md#duet-bar-timing) for an existing generated MIDI or to retry a failed follow-up. Unset `MUSICAI_DUET_LOCAL_EVAL` to disable new analysis. Completed bar maps remain available.

## Authorized YouTube audio import

The optional YouTube ingest endpoint is disabled by default. For an authorized private trial, install `backend/requirements-youtube.txt` in the API's Python environment, put Node.js 22 or newer, FFmpeg and ffprobe on the API's PATH, and set `MUSICAI_YOUTUBE_IMPORT=1` in the API process. The worker uses the existing Transkun runtime and job flow.

Enable retrieval only with YouTube authorization for the automated download and applicable rights-holder permission for the audio. When those permissions are unavailable, import a permitted original audio file or MIDI file. The YouTube player and Data API have separate rules for playback and audiovisual content. [YouTube Terms of Service](https://www.youtube.com/t/terms) · [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies/)

Retrieval takes at most 90 seconds and accepts up to 50 MiB within the server's configured upload limit and 30 minutes of audio. The same request converts the audio to canonical WAV, which can add up to 70 seconds including the WebM probe. Study allows 180 seconds for the receipt. The [private staging configuration](../docs/PRIVATE_STAGING.md#build-and-start) gives the upstream 190 seconds and checks for the optional runtime when enabled. Keep this path available only to trusted users. The audio and its converted copy are stored using the same retention rules as uploaded project audio. Integration tests cover the API and real local audio conversion with a simulated download. Check authorized live retrieval through the intended ingress before enabling it for a trial.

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
