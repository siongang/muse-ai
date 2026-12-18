# Private piano staging

For the containerized application and operator handoff, see [Portable private deployment](PORTABLE_DEPLOYMENT.md). The existing systemd instructions below remain the host-native reference.

Use one dedicated host for Caddy, Next, FastAPI, one Transkun worker, PostgreSQL, Redis and media. Expose the app to one trusted tester through an authorized SSH tunnel. Bind all application listeners to IPv4 loopback. Caddy requires the tester's password on every application path, including static assets, health and legacy media. The browser and SSH server see cleartext HTTP only on their own loopback interfaces. Use an existing approved SSH address and key-based access. For a remote tester, restrict the SSH account to local port forwarding to 127.0.0.1:18080 only. Disable shell, command and subsystem access so the tester cannot bypass Caddy. The host firewall should allow SSH only from permitted clients. On the host, local processes can reach the upstreams directly, so use a dedicated host without untrusted local users.

## Build and start

Use a clean checkout of the approved release, Node 22, Caddy 2.10, a Python 3.11 piano environment and FFmpeg/ffprobe. Follow the [backend runtime instructions](../backend/README.md#transkun-for-solo-piano). Fetch dependencies and the bundled Transkun V2 checkpoint from the published distribution through the requirements file. Review the applicable software, checkpoint and recording terms before redistribution. A supported CPU runtime is needed for the target OS and architecture.

Keep environment files outside the checkout with restrictive permissions. Supply the same PostgreSQL URL, Redis settings and absolute durable media path to both API and worker. Use a dedicated Redis instance bound to 127.0.0.1 with password authentication, AOF enabled on persistent storage, and a no-eviction policy. A Redis password made of random hex characters avoids URL interpolation problems in the Celery broker settings. Bind PostgreSQL to loopback or use a local Unix socket. Set these values in the runtime environment:

- `DATABASE_URL` for the staging PostgreSQL database. Use the explicit `postgresql+psycopg2://` scheme with the piano runtime’s psycopg2 driver.
- `REDIS_HOST=127.0.0.1`, `REDIS_PORT`, `REDIS_DB` and `REDIS_PASSWORD` for the dedicated queue.
- `STORAGE_ROOT` for the mounted persistent media directory shared by API and worker.
- `MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2` for API and worker.
- `MUSICAI_MAX_UPLOAD_MIB=50` for the staging API. Use a release with support for this setting.
- For an authorized YouTube trial, set `MUSICAI_YOUTUBE_IMPORT=1` in the API and preflight environment and [install the optional API dependencies](../backend/README.md#authorized-youtube-audio-import). Leave the flag unset for file imports alone.
- `NEXT_PUBLIC_API_BASE_URL=/api` for Next at build and runtime.
- `MUSICAI_TESTER_HASH` for Caddy. Generate it with `caddy hash-password` and store the resulting bcrypt string as a literal value. Share the plaintext password privately with the tester.
- Optionally set `MUSICAI_PRIVATE_PORT`, `MUSICAI_API_PORT` and `MUSICAI_WEB_PORT` if the corresponding defaults 18080, 18000 and 13000 are occupied. Use the same ports in the process commands.

Run from the repository root with the piano environment active:

```sh
deploy/private/preflight.sh config
(cd frontend && npm ci && env -u NEXT_PUBLIC_API_BASE_URL npm run check && npm run build)
alembic upgrade head
```

On Linux, use the systemd units below. For a manual rehearsal, run the following as separate foreground services. Set each process's environment explicitly and do not run them as root. The gateway needs its own Caddy settings and credential hash.

```sh
(cd backend && exec uvicorn app.main:app --host 127.0.0.1 --port "${MUSICAI_API_PORT:-18000}")
(cd backend && exec celery -A app.celery_app worker --loglevel=info --pool=solo)
(cd frontend && exec npm start -- --hostname 127.0.0.1 --port "${MUSICAI_WEB_PORT:-13000}")
caddy run --config deploy/private/Caddyfile
deploy/private/preflight.sh ready
```

The readiness check covers the Study route, migration heads, broker/worker ping, API provider discovery and anonymous denial. Ensure API and worker service accounts can both write to the mounted media directory. From the tester's machine, establish the loopback forward using the assigned SSH address:

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18080:127.0.0.1:18080 tester@approved-host
```

Open `http://127.0.0.1:18080/study` and sign in with the Caddy account `tester`. The same URL works locally in rehearsal without SSH. Caddy preserves `/api` when routing to FastAPI and sends all other paths to Next. It drops the tester credential before forwarding. The gateway allows a 52 MiB HTTP request body to accommodate multipart overhead around the 50 MiB audio input limit. Caddy's upstream response-header timeout and the Next fallback proxy timeout are both 190 seconds. Study gives YouTube ingest 180 seconds to return the source receipt. Record the request size and elapsed time through the gateway, including valid uploads above 10 MiB, a valid 50 MiB file, rejection above 50 MiB and a slow conversion. API health is liveness. Confirm actual readiness by waiting for a permitted piano upload to produce Transkun MIDI and notes, seeking in returned media and reopening the saved study.

## Landing-only local rehearsal

Run the landing entry as a separate Caddy process with the MUS-81 landing build and
beta request endpoint listening on loopback. This entry accepts anonymous requests
from the local machine and binds to loopback itself. Leave the authenticated Studio
entry running under its existing configuration.

```sh
caddy run --adapter caddyfile --config deploy/private/Caddyfile.landing
python3 deploy/private/check_landing_gateway.py
```

`MUSICAI_LANDING_PORT` defaults to `18081`. The upstreams use
`MUSICAI_WEB_PORT` and `MUSICAI_API_PORT`, defaulting to `13000` and `18000`.
The smoke check uses two synthetic upstreams and dynamically selected loopback
ports. Navigate to `http://127.0.0.1:18081/` with the real local build for an
integration check.

Allowed routes are GET and HEAD for the landing page, icon, three explicit demo
assets, and generated Next JS, CSS, fonts and icons. The only allowed write is
POST `/api/beta-requests`, with a 16 KiB gateway body limit. Review the compiled
static files and demo media for intended distribution before using this profile
beyond rehearsal. A combined Next build can expose Studio client bundles through
its static namespace, so use separately built or explicitly curated landing assets
before external distribution.

Per-user project, job, artifact, agent, waveform and legacy download access remains
[MUS-13](https://linear.app/music-ai-platform/issue/MUS-13). Verify those paths with
two authenticated users, including indirect artifact references, before admitting
multiple testers to the workspace.

## Linux service supervision

The [systemd units](../deploy/private/systemd/) use the default loopback ports. Point
`/opt/musicai/current` at the approved built checkout and install the Python runtime at
`/opt/musicai/piano-venv`. The units expect Node 22 and Caddy at `/usr/bin/node` and
`/usr/bin/caddy`. Adjust unit overrides if the host uses different executable paths.
Create non-login system accounts and groups called `musicai` and `musicai-gateway`.
Both need read access to their code or configuration, and `musicai` needs write
access to the shared persistent filesystem mounted at `/srv/musicai/media`. The
API and worker require that exact mount to be present at startup.

Set `STORAGE_ROOT=/srv/musicai/media` in `/etc/musicai/backend.env` alongside the
database, queue, provider and API settings above. Put the tester bcrypt hash only in
`/etc/musicai/gateway.env` as `MUSICAI_TESTER_HASH='…'`. Use systemd environment-file
syntax with one assignment per line and keep both files owned by root with mode
`0600`. Leave the port overrides unset for this layout. Build Next with the
relative API base and run migrations before starting API and worker. Start the
dedicated PostgreSQL and Redis services before the application units, and arrange
for them and the media mount to be available at boot.

From the checkout on the approved host:

```sh
sudo systemd-analyze verify deploy/private/systemd/*.service
sudo install -m 0644 deploy/private/systemd/*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start musicai-api musicai-worker musicai-web
sudo systemctl start musicai-gateway
sudo journalctl -u musicai-api -u musicai-worker -u musicai-web -u musicai-gateway -n 80
```

Run the readiness and recording checks above before opening tester access. After
validation, enable the four units with `systemctl enable` for reboot recovery.
For a deploy, stop `musicai-gateway` first, stop `musicai-api` to close submissions,
then drain and stop `musicai-worker`. Stop `musicai-web` before moving the
release symlink. The worker receives a warm shutdown signal and has an extended
stop timeout. Check the queue and job state before maintenance rather than relying
on the timeout to drain queued work. After the backup, release switch and
migration, start and verify the services in the same order as above.

## Deploy, restart and restore

Before an upgrade, close tester ingress, stop API submissions and let the worker drain. Check the database and worker logs for queued and running jobs. Stop the worker cleanly, then take a matched PostgreSQL dump and media backup while the stack is quiescent. Keep backups private and copy them off-host to approved storage. Save the release commit and environment references without logging secret values. Retain the dedicated Redis data across ordinary restarts. For a recovery from a matched quiescent database/media backup use a fresh empty dedicated queue so a newer message cannot target stale database state.

Restore the dump and complete media tree into an isolated database and media directory. Verify project/job IDs, note and MIDI lineage, media checksums and a nonzero byte-range response before resuming access. The [local restore rehearsal](../backend/README.md#rehearse-backup-restart-and-restore-locally) provides commands and the completed-job checks. Use the previous release and matched backup for rollback when a migration or newly written artifacts are incompatible. Record queued-job restart outcomes separately from a clean drain. Preserve queue and database for diagnosis of an interrupted run. Investigate stale jobs before resubmitting through the API and preserve existing successful artifacts.

Before admitting the tester, prove the approved host's persistent mounts, firewall and SSH rules, cold start, queued-job restart and restore over the tunnel. Capture queue delay, wall time, peak RSS and disk use with the release commit. Local rehearsal results apply to the local runtime. A multi-account release additionally needs server-side ownership, authorization and resource/retention controls.

[MUS-86](https://linear.app/music-ai-platform/issue/MUS-86) tracks deployment preparation. [MUS-12](https://linear.app/music-ai-platform/issue/MUS-12) tracks staging workflow and recovery evidence.
