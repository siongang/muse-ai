# Portable private deployment

This is the operator contract for the Music Assistant application images. The
initial deployment serves one trusted tester and runs one CPU inference job at a
time. The infrastructure operator supplies the host, HTTPS ingress, secrets,
PostgreSQL, Redis and durable media. The existing
[private staging runbook](PRIVATE_STAGING.md) also supports a systemd installation.
Host installation and external reachability remain deployment acceptance work
under [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12).

## Images and release

Each release comes from one reviewed repository commit. Build at the repository
root using Docker Engine and Compose v2. The release architecture is Linux amd64. The web, API and Transkun worker
also have native arm64 dependency inputs for local Apple Silicon rehearsal.
Set `MUSICAI_PLATFORM=linux/arm64` when starting Compose on that architecture.
The optional Demucs and Basic Pitch worker images remain amd64-only.

| Image | Default command | Container port | Readiness |
|---|---|---|---|
| `ghcr.io/siongang/muse-ai-web` | `npm start -- --hostname 0.0.0.0` | 3000 | HTTP GET `/` |
| `ghcr.io/siongang/muse-ai-api` | `uvicorn app.main:app --host 0.0.0.0 --port 8000` | 8000 | HTTP GET `/api/health` for liveness; database and provider API checks for service readiness |
| `ghcr.io/siongang/muse-ai-worker` | `python -m app.worker` | — | Worker-validated provider lease in Redis, refreshed every 10 seconds and expiring after 45 seconds |
| API image as migration job | `alembic upgrade head` | — | Exit 0 before admitting API or worker traffic |

The workflow [Portable container images](../.github/workflows/container-images.yml)
builds and runs the private smoke on pull requests and main. The optional
`publish` input to a main-branch manual dispatch publishes those exact tested
local image builds to GHCR with `sha-<commit>` tags. The job summary lists
canonical `image@sha256:...` references to deploy and retain for rollback.
Keep the three references and infrastructure configuration together as one
release record. Configure the registry pull identity with read access to each
package (for a private registry, provision an appropriate read-only credential
and an image pull secret on the deployment platform).

Dependencies and model versions come from the Python 3.11 Linux amd64
`requirements-{api,youtube,transkun,demucs,basic-pitch}-linux-amd64.lock` files and
`frontend/package-lock.json`. The Transkun and Demucs workers use the CPU
PyTorch index.
Transkun validates its packaged checkpoint before advertising readiness.
The API image packages the pinned optional YouTube downloader, EJS scripts
and Node 22. Enable the existing `MUSICAI_YOUTUBE_IMPORT=1` flag for authorized
private testing; the model workers do not need the downloader.
The API image contains FFmpeg for upload conversion, shared database/artifact
contracts and broker clients. It can discover and submit to the isolated
worker without model imports. Review the model and checkpoint distribution
terms before enabling registry distribution. Image builds also use versioned
Linux base images and upstream OS package repositories; rebuilds can produce
different bytes, which is why deployment references use recorded digests.

The first worker profile is `transkun_v2`. Two optional CPU-only build targets,
`worker-demucs` and `worker-basic-pitch`, isolate their model dependencies.
Build either explicitly, for example
`docker build --platform linux/amd64 -f backend/Dockerfile --target worker-demucs -t musicai-demucs:local .`.
The optional `all-models` Compose profile enables both additional workers.
The release job publishes only web, API and Transkun. Build and distribute
the optional images separately before enabling those workers outside Compose.
Capabilities without ready workers
remain explicitly unavailable. The isolated launch validates the selected model
before reporting readiness, and the API routes submissions to that provider's
queue (for example, `provider.transkun_v2`). The provider is recorded with the
job and its output. The lease indicates a connected capable worker. Individual recordings still need job completion checks.

## Run locally with Docker Compose

The repository's [compose.yaml](../compose.yaml) provides a localhost gateway,
Next.js, FastAPI, Celery, PostgreSQL and persistent Redis. PostgreSQL and Redis
are reachable through Compose service DNS only. The gateway is bound to
`127.0.0.1:18080` and requires the tester credentials on all paths, including
downloads. Use disposable data during the first run.

From the repository root, create private configuration outside the checkout.
The following values generate fresh credentials for a new local stack; retain
the same values while using its volumes.

```sh
umask 077
mkdir -p "$HOME/.config/musicai-compose"
export MUSICAI_BACKEND_ENV="$HOME/.config/musicai-compose/backend.env"
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export TESTER_PASSWORD="$(openssl rand -hex 24)"
export MUSICAI_TESTER_HASH="$(docker run --rm caddy:2.10-alpine caddy hash-password --plaintext "$TESTER_PASSWORD")"

cat > "$MUSICAI_BACKEND_ENV" <<ENV
DATABASE_URL=postgresql+psycopg2://musicai:$POSTGRES_PASSWORD@postgres:5432/musicai
REDIS_HOST=redis
MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2
MUSICAI_MAX_UPLOAD_MIB=50
MUSICAI_STORAGE_BACKEND=local
ENV

docker compose build
docker compose up --detach --wait --wait-timeout 300 --no-build
docker compose ps --all
```

Store the exported secrets securely for subsequent shells. The base Compose
stack deliberately uses a dedicated internal passwordless local Redis.
For another deployment, use an authenticated private Redis instance and set
the broker variables listed below. Always supply the matching PostgreSQL
password. Container startup waits for PostgreSQL health, a successful migration
job and Redis health. The worker may take additional time to load Transkun on
its first start. The startup migration runs from the exact API image used by the rest of the stack.

There is a [repeatable smoke script](../deploy/compose/smoke.py) that uploads a
two-second authored WAV by default or a permitted WAV supplied with `--source`.
It checks the canonical and original bytes and waveform,
queues a real CPU transcription, verifies MIDI and note-event formats and
lineage, and prints artifact IDs and SHA-256 digests. Its Python dependencies are
`httpx==0.28.1` and `mido==1.3.3`.

```sh
curl -i http://127.0.0.1:18080/api/health
curl -fsS -u "tester:$TESTER_PASSWORD" http://127.0.0.1:18080/api/health
umask 077
backup_dir=$(mktemp -d "$HOME/musicai-backup.XXXXXXXX")
python deploy/compose/smoke.py --password "$TESTER_PASSWORD" > "$backup_dir/smoke.json"
echo "$backup_dir"
```

The first request should return 401. The second should return HTTP 200. Save the
smoke output privately as recovery evidence. CI uses FFmpeg in the API image to
extract five seconds of the repository's existing piano study demo and requires
detected notes in both the filesystem and MinIO smoke. Open
`http://127.0.0.1:18080/study` in a browser with the tester credentials for the
playback/reopen check. The root path serves the beta landing page. Leave
`MUSICAI_BETA_REQUESTS` unset unless collecting beta requests is intended.
Keep Compose volume removal out of normal shutdown,
restart and redeploy operations.

### Run all three model workers

The base stack starts one Transkun worker. When you want all three CPU
worker profiles running, use a single Compose command:

```sh
docker compose --profile all-models up -d --build --wait --wait-timeout 600
```

The Transkun worker follows `MUSICAI_PLATFORM`. Demucs and Basic Pitch
use Linux amd64, including in an Apple Silicon local rehearsal (Rosetta
emulation in Colima). Each worker has its own dependencies and provider
queue in the same Redis broker. A fresh Demucs container needs access to
`dl.fbaipublicfiles.com` for its checkpoint or a preloaded Torch cache. The API advertises a provider when its worker
has validated the model and published a readiness lease.

Run the multi-model smoke with a short permitted piano recording.
Optionally supply mixed audio to Demucs with `--mixed-source`.

```sh
python deploy/compose/smoke_workers.py --password "$TESTER_PASSWORD" \
  --source /path/to/piano.wav --mixed-source /path/to/mix.wav
```

The test submits explicitly pinned jobs, checks lineage, notes, MIDI and
four readable audio stems, and reports real model metadata and wall time.
The native amd64 CI multi-model test submits all three before waiting
and repeats the test with MinIO. The default local smoke runs them sequentially to avoid competing for
limited CPU and memory. Each worker independently permits one job; a
global CPU/GPU concurrency policy is future work under MUS-100.

Stop the optional workers explicitly when returning to the single-worker
mode, after queued and running jobs are complete:

```sh
docker compose --profile all-models stop worker-demucs worker-basic-pitch
```

To stop the entire multi-worker stack, use
`docker compose --profile all-models stop`. The DuET provider is a
separate noncommercial evaluation runtime described in the backend README.
See the [multi-model rehearsal journal](dev-journal/2026-12-17-multi-model-worker-validation.md)
for measured results.

### Disposable MinIO test

The [object-storage override](../compose.s3.yaml) replaces the shared media
mounts on the API and worker with independent container-local writable scratch.
A dedicated MinIO container (public Chainguard image, pinned by digest) and one-time bucket initialization service supply
a local S3-compatible endpoint. The underlying durable bucket has its own
Compose volume. The CI smoke also exercises this topology with the same images. Its filesystem stage recreates containers and restores a matched backup into a fresh project using the original artifact hashes.

Use a fresh Compose project, leaving the filesystem-backed stack stopped while
the new gateway uses its localhost port. Docker Compose v2.24.4 or later is
required for the volume reset syntax.

```sh
docker compose stop
export MINIO_ROOT_USER=musicai-local
export MINIO_ROOT_PASSWORD="$(openssl rand -hex 24)"
docker compose -p musicai-object -f compose.yaml -f compose.s3.yaml up \
  --detach --wait --wait-timeout 300 --no-build
docker compose -p musicai-object -f compose.yaml -f compose.s3.yaml ps --all
python deploy/compose/smoke.py --password "$TESTER_PASSWORD"
```

The override's root credentials belong only to disposable MinIO. An existing
operator-provided object store uses the restricted app identity and runtime
variables below.

## Runtime configuration

Supply the same database, broker, storage adapter and default provider settings
to the API, worker and migration job, using private environment or secret
injection. The image and frontend client use the same-origin `/api` prefix.
Neither service needs a rebuilt image for new service DNS names or credentials.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Runtime SQLAlchemy URL, initial PostgreSQL scheme `postgresql+psycopg2://` |
| `REDIS_URL` or `REDIS_HOST`, `REDIS_PORT`, `REDIS_DB`, `REDIS_PASSWORD` | Private broker and result store, database defaults to 0; for TLS use `rediss://host:6379/0?ssl_cert_reqs=required` with the CA trusted by the API and worker |
| `MUSICAI_ISOLATED_WORKERS=1` | Enable broker-backed provider availability and provider-pinned queues; initially enabled by container images |
| `MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2` | Initial piano model selection |
| `MUSICAI_WORKER_PROVIDER=transkun_v2` | Worker-only selection. Compose pins it per worker. Omit it from shared environment files |
| `MUSICAI_MAX_UPLOAD_MIB=50` | Compressed upload byte limit |
| `MUSICAI_YOUTUBE_IMPORT=1` | Enable optional authorized YouTube import in the API. Default disabled. |
| `MUSICAI_STORAGE_BACKEND=local` | Shared persistent filesystem, with absolute `STORAGE_ROOT` (container default `/media`) |
| `MUSICAI_STORAGE_BACKEND=s3` | S3-compatible durable media, with process-local writable `STORAGE_ROOT` for scratch |
| `MUSICAI_S3_BUCKET`, `MUSICAI_S3_ENDPOINT` | Existing bucket and optional custom S3 endpoint URL; custom endpoints use path addressing |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_DEFAULT_REGION` | Standard AWS SDK credential/region configuration; supply a scoped storage identity through secrets |

A local volume deployment needs the same durable `/media` filesystem mounted
on API and worker with write access for runtime UID/GID 10001. For object mode,
provide a separate writable scratch area to each process, a private bucket
accessible to both, and read/write/list/delete access scoped to that bucket.
Use a trusted HTTPS endpoint (or the operator's protected in-cluster service
network for the local test server). The application transports media through
its authenticated API and supports byte-range reads for seeking. Keep storage
keys unchanged when relocating media; database records refer to them and
preserve artifact identity and lineage. Conversion, waveform generation and
model execution materialize local files as needed.

## Infrastructure contract

A platform such as Kubernetes can translate this topology to a migration Job,
two application Deployments/Services, one worker Deployment, internal database
and broker Services, and an ingress at a single HTTPS origin. Use one replica
for each process initially, one active worker job per deployment, and a
rolling-update strategy that drains the old worker before starting the new
worker. Keep the worker's port closed. PostgreSQL and Redis require persistent
storage, private networking and their own recovery policy. Redis should use
append-only persistence and a no-eviction memory policy. Ensure maintenance
can stop API submissions independently of the worker.

Route `/api` and `/api/*` directly to FastAPI with the prefix intact, and all
other paths to Next.js. Restrict every path behind the staging access boundary.
An existing ingress can provide authentication instead of the Compose Caddy
gateway. If using gateway Basic Auth, remove the credentials before proxying.
TLS terminates at the approved ingress. Use a 52 MiB HTTP body limit for a
50 MiB upload and permit 190 seconds for upstream API conversion responses.
The Compose gateway and API expose narrower loopback private access for local
rehearsal. Public multi-user access requires the server-side ownership scope
in [MUS-13](https://linear.app/music-ai-platform/issue/MUS-13).

Allow migration, checkpoint-loading and cold-start time before enabling traffic.
Use HTTP `/api/health` as the API liveness probe, a separate database/provider
query to monitor readiness, and `/` as the web startup probe. The worker's
health check uses its provider lease. A provider can briefly remain discoverable
after a stopped worker until that lease expires. Broker and database recovery
must preserve the existing job attempt-fencing rules.

The initial solo Celery pool processes one job at a time. Its configured
Celery soft/hard task time limits do not enforce deadlines with the solo
pool. Use application logs, queue age, worker/container memory and elapsed job
time to monitor jobs, and allow a graceful shutdown of at least one hour.
The native arm64 five-second piano rehearsal sampled approximately 2.0 GiB peak
worker RSS. Resource requests and memory limits for Linux amd64 should be set
after measuring CPU transcription against representative permitted recordings.
The short CI fixture is a correctness smoke, with no production capacity or
accuracy claim. Reserve sufficient local disk for original and converted
audio, outputs, processing scratch, image layers and model checkpoints.
Keep the deployment to one trusted tester while stronger upload duration,
processing and ownership constraints await their separate acceptance.

## What happens after an outage

PostgreSQL owns the job and artifact records. Durable media must survive
alongside the database. Redis holds queued and unacknowledged deliveries.
Use a dedicated persistent Redis with AOF and no eviction. AOF with the
default every-second sync can lose recent writes after power loss.
Keep a matched backup and verify restore before relying on any host.

Losing a browser connection does not cancel a submitted job. Reopen the
saved revision when connectivity returns. If the upload or submission was
interrupted before confirmation, check for the existing job before retrying.

Isolated workers renew their PostgreSQL job lease every 15 seconds.
After 60 seconds without renewal another attempt can start from the
beginning. An old attempt cannot renew an expired claim or publish over
a replacement. An isolated worker checks its provider every 10 seconds
and replaces one missing delivery when the provider queue is empty.
A queued job must have been idle for 45 seconds. The same cooldown
limits repeat sends if the broker fails during recovery. Terminal
failures still require explicit resubmission.

Allow up to two minutes for recovery to **start** with an idle matching
worker, a healthy broker, PostgreSQL and accessible media. This is a test
target for a single lost job. Backlogs, infrastructure recovery, model
loading and inference duration can add time. A hung process can still
renew its claim. Monitor old jobs and replace stalled workers. Drain old
workers before upgrading because their existing claims retain the older
expiry. Do not run two independent deployments against the same job database.

Compose configures worker restart after an unexpected exit. An intentional
stop or a full host reboot may require bringing the stack back up. Confirm
the operator's restart, persistent volume and backup policies separately
for k3s. The disposable CI rehearsal in `deploy/compose/job_recovery.py`
removes a queued delivery and kills a busy worker in separate trials.
It starts a replacement container and times recovery without manual job
submission or clock changes. Never run this against a live stack.

## Backup and recovery with Compose

The following commands apply to the shared volume mode. Close the gateway,
stop new API submissions, and drain the worker. Query the dedicated database and
worker logs to verify that no jobs remain queued or running.

```sh
docker compose stop gateway api web
docker compose exec -T postgres psql -U musicai -d musicai \
  -c "SELECT status, count(*) FROM jobs GROUP BY status"
# Continue once the worker has drained and completed its pending jobs.
docker compose stop worker
umask 077
: "${backup_dir:?Set the private backup directory from the smoke check}"
docker compose exec -T postgres pg_dump -U musicai -d musicai -Fc > "$backup_dir/database.dump"
docker compose run --rm --no-deps -T --entrypoint tar api -C /media -cf - . > "$backup_dir/media.tar"
(cd "$backup_dir" && sha256sum database.dump media.tar smoke.json > SHA256SUMS)
```

Save the image digests and the secret/configuration references with the private
backup, retain the volumes and restart on failure using the previous tested
release. Store the matched backup securely outside the host. A quiescent
restore generally uses a new empty dedicated Redis queue to avoid replaying
jobs from a newer database state.

Verify the backup in a distinct Compose project, with the original gateway
stopped so the rehearsal does not compete for its port. Ensure the restore
project has newly allocated volumes.

```sh
(cd "${backup_dir:?Set the private backup directory}" && sha256sum -c SHA256SUMS) || exit 1
docker compose -p musicai-restore up -d --wait postgres redis
docker compose -p musicai-restore exec -T postgres pg_restore \
  -U musicai -d musicai --exit-on-error < "$backup_dir/database.dump"
docker compose -p musicai-restore run --rm --no-deps -T --entrypoint tar api \
  -C /media -xf - < "$backup_dir/media.tar"
docker compose -p musicai-restore up -d --wait --wait-timeout 300 --no-build
```

Use [verify_media.py](../deploy/compose/verify_media.py) with the saved
JSON output from the smoke to fetch the restored project and artifacts and
compare SHA-256 values.

```sh
python deploy/compose/verify_media.py "$backup_dir/smoke.json" --password "$TESTER_PASSWORD"
```

Exercise byte-range seeking and the saved
study reopen flow in the browser. Capture the before/after IDs, lineage,
checksums and readiness checks before enabling traffic. Test an ordinary
restart with retained Redis data separately from a quiescent backup restore.
If a migration is incompatible with the older release, restore that release's
matched database/media backup rather than assuming an image rollback will
undo a data migration.

For object storage, quiesce the same way and back up the complete durable
object set together with PostgreSQL. Preserve both original and canonical
audio keys and derivative artifact keys. Restore to an isolated bucket before
changing the application endpoint or bucket configuration. Quiesce the source
deployment before relocating media between filesystem and S3. The
[registered media transfer utility](../backend/scripts/dev/transfer_media.py)
copies all database-referenced canonical, original and derivative keys. It
verifies destination SHA-256, refuses to overwrite conflicting bytes, and can
resume idempotently. Use the matching database URL and private S3 environment
variables, create the destination bucket, then run from a checkout with the
lightweight API dependencies installed.

```sh
PYTHONPATH=backend python backend/scripts/dev/transfer_media.py to-s3 --local-root /path/to/media
# To return to filesystem storage, use a newly allocated destination directory.
PYTHONPATH=backend python backend/scripts/dev/transfer_media.py from-s3 --local-root /path/to/restore
```

Save the verified counts and bytes. Switch both API and worker together using
the same database. Keep the source media and matching database backup until
validation finishes. An object store and its backup/restore policy remain
operator-owned.

## Acceptance evidence and limits

The full protected Compose rehearsal passed on a native Linux arm64 Colima VM,
including filesystem and actual MinIO, container recreation and fresh
database/media restore. A separate disposable test interrupted an idle worker,
queued a job during its expiring readiness lease, restarted persistent Redis and
restarted the worker. The same queued job succeeded. A native Linux amd64 GitHub runner also built the images and passed both storage
modes, container recreation and restore. See the [architecture journal](dev-journal/2026-12-17-portable-deployment.md)
for measured results and verification details.

GHCR publication, host-specific image references, ingress/HTTPS, configured
credentials, representative resource usage, browser saved-study reopen and
host recovery remain deployment evidence to collect. The initial worker processes
one CPU job and has the solo-pool timeout limitation noted above.
