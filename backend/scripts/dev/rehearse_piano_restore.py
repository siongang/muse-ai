"""Opt-in, disposable local HTTP and backup rehearsal for a real piano recording."""

import argparse
import hashlib
import io
import os
from contextlib import ExitStack, contextmanager
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlencode

import httpx
from celery import Celery
from mido import MidiFile
from redis import Redis
from redis.exceptions import ConnectionError as RedisConnectionError

ROOT = Path(__file__).resolve().parents[3]
LOOPBACK = "127.0.0.1"
PROVIDER = "transkun_v2"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def random_port():
    with socket.socket() as listener:
        listener.bind((LOOPBACK, 0))
        return listener.getsockname()[1]


@contextmanager
def process(command, log, env, *, pass_fds=()):
    with log.open("ab") as output:
        child = subprocess.Popen(
            command, cwd=ROOT / "backend", env=env, stdout=output,
            stderr=subprocess.STDOUT, pass_fds=pass_fds,
        )
        try:
            yield child
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


def wait_for(check, child):
    for _ in range(120):
        require(child.poll() is None, "Service exited during startup")
        if check():
            require(child.poll() is None, "Service exited during startup")
            return
        time.sleep(0.25)
    raise RuntimeError("Service startup timed out")


class Rehearsal:
    def __init__(self, scratch, options):
        self.scratch = scratch
        self.pg_bin = options.pg_bin
        self.timeout = options.timeout
        self.caddy = options.caddy
        self.caddyfile = options.caddyfile
        self.env = {
            "PATH": os.environ["PATH"],
            "LC_ALL": "C",
            "HOME": str(scratch),
            "TMPDIR": str(scratch),
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHON_DOTENV_DISABLED": "1",
            "MUSICAI_MIDI_TRANSCRIPTION_PROVIDER": PROVIDER,
            "MUSICAI_MAX_UPLOAD_MIB": "50",
        }

    def command(self, args):
        with (self.scratch / "setup.log").open("ab") as log:
            subprocess.run(
                args, cwd=ROOT / "backend", env=self.env,
                stdout=log, stderr=subprocess.STDOUT, check=True, timeout=90,
            )

    def pg(self, executable, *args):
        self.command([self.pg_bin / executable, *args])

    @contextmanager
    def database(self, name):
        cluster = self.scratch / name
        sockets = self.scratch / f"{name}-sock"
        if not cluster.exists():
            sockets.mkdir(mode=0o700)
            self.pg("initdb", "-D", cluster, "-U", "rehearsal", "-A", "trust",
                    "--locale=C", "--encoding=UTF8")
        port = str(random_port())
        query = urlencode({"host": str(sockets), "port": port})
        self.env["DATABASE_URL"] = f"postgresql+psycopg2://rehearsal@/postgres?{query}"
        try:
            self.pg("pg_ctl", "-D", cluster, "-l", self.scratch / f"{name}.log",
                    "-o", f"-c listen_addresses='' -k {sockets} -p {port}",
                    "-w", "start")
            yield ["-h", sockets, "-p", port, "-U", "rehearsal", "-d", "postgres"]
        finally:
            if (cluster / "postmaster.pid").exists():
                self.pg("pg_ctl", "-D", cluster, "-m", "fast", "-w", "stop")

    @contextmanager
    def broker(self):
        config = self.scratch / "redis.conf"
        with process(["redis-server", config], self.scratch / "redis.log", self.env) as broker:
            with Redis(host=LOOPBACK, port=int(self.env["REDIS_PORT"]),
                       password=self.env["REDIS_PASSWORD"], socket_timeout=1) as client:
                def redis_ready():
                    try:
                        return client.ping()
                    except RedisConnectionError:
                        return False

                wait_for(redis_ready, broker)
                yield client

    @contextmanager
    def app(self, storage):
        redis_dir = Path(tempfile.mkdtemp(prefix="redis-", dir=self.scratch))
        self.env.update(
            STORAGE_ROOT=str(storage), REDIS_HOST=LOOPBACK, REDIS_DB="0",
            REDIS_PORT=str(random_port()), REDIS_PASSWORD=secrets.token_hex(24),
        )
        redis_configuration = self.scratch / "redis.conf"
        redis_configuration.write_text(
            f"bind {LOOPBACK}\nport {self.env['REDIS_PORT']}\nprotected-mode yes\n"
            f"requirepass {self.env['REDIS_PASSWORD']}\nsave \"\"\n"
            f"dir {redis_dir}\nappendonly yes\nappendfsync always\n"
        )
        with ExitStack() as services, socket.socket() as listener:
            listener.bind((LOOPBACK, 0))
            listener.listen()
            api_port = listener.getsockname()[1]
            api_command = [sys.executable, "-m", "uvicorn", "app.main:app",
                           "--fd", str(listener.fileno()), "--no-access-log"]
            api = services.enter_context(process(
                api_command, self.scratch / "api.log", self.env,
                pass_fds=(listener.fileno(),),
            ))
            listener.close()
            port, auth = api_port, None
            if self.caddy:
                port = random_port()
                password = secrets.token_urlsafe(32)
                hashed = subprocess.check_output(
                    [self.caddy, "hash-password"], input=password + "\n",
                    text=True, env=self.env, stderr=subprocess.DEVNULL,
                ).strip()
                gateway_env = dict(
                    self.env, MUSICAI_PRIVATE_PORT=str(port),
                    MUSICAI_API_PORT=str(api_port), MUSICAI_WEB_PORT=str(random_port()),
                    MUSICAI_TESTER_HASH=hashed,
                )
                services.enter_context(process(
                    [self.caddy, "run", "--config", self.caddyfile],
                    self.scratch / "gateway.log", gateway_env,
                ))
                auth = ("tester", password)
            http = services.enter_context(httpx.Client(
                base_url=f"http://{LOOPBACK}:{port}", auth=auth, trust_env=False, timeout=125,
            ))

            def api_ready():
                try:
                    return http.get("/api/health", timeout=1).status_code == 200
                except httpx.TransportError:
                    return False

            wait_for(api_ready, api)
            if auth:
                for endpoint in ("/", "/study", "/api/health", "/api/projects", "/api/audio/files/example"):
                    require(http.get(endpoint, auth=None).status_code == 401,
                            f"Anonymous request was not denied for {endpoint}")
            yield http

    @contextmanager
    def worker(self, *, queued_job=False):
        command = [
            sys.executable, "-m", "celery", "-A", "app.celery_app", "worker",
            "--loglevel=INFO", "--pool=solo", "--without-gossip",
            "--without-heartbeat", "--without-mingle",
        ]
        with process(command, self.scratch / "worker.log", self.env) as worker:
            # A solo worker cannot answer control messages during inference.
            # For queued work, poll the job and sample RSS immediately instead.
            if not queued_job:
                password = self.env["REDIS_PASSWORD"]
                port = self.env["REDIS_PORT"]
                with Celery(broker=f"redis://:{password}@{LOOPBACK}:{port}/0") as probe:
                    wait_for(lambda: probe.control.ping(timeout=0.5), worker)
            yield worker

    def submit(self, http, fixture):
        project = request(http.post("/api/projects", json={"name": "Piano restore rehearsal"}), 201)
        project_url = f"/api/projects/{project['id']}"
        with fixture.open("rb") as recording:
            upload = request(http.post(
                f"{project_url}/artifacts/source-audio",
                files={"file": ("piano" + fixture.suffix, recording)},
            ), 201)
        source_id = upload["artifact_id"]
        job = request(http.post(f"{project_url}/jobs", json={
            "capability": "midi_transcription",
            "input": {"input_artifact_id": source_id},
        }), 201)
        require(job["provider_key"] == PROVIDER, "API did not select the configured default")
        require(job["status"] == "queued", "Job was not queued with worker offline")
        return project_url, job["job_id"], source_id

    def wait_for_job(self, http, worker, project_url, job_id):
        deadline = time.monotonic() + self.timeout
        peak_rss_kib = 0
        while time.monotonic() < deadline:
            require(worker.poll() is None, "Celery worker exited")
            rss = subprocess.check_output(
                ["ps", "-o", "rss=", "-p", str(worker.pid)], text=True, env=self.env,
            )
            peak_rss_kib = max(peak_rss_kib, int(rss.strip()))
            job = request(http.get(f"{project_url}/jobs/{job_id}"))
            if job["status"] == "succeeded":
                return peak_rss_kib
            require(job["status"] != "failed", "Transcription failed; inspect private logs")
            time.sleep(1)
        raise RuntimeError("Transcription timed out")


def request(response, expected=200):
    require(response.status_code == expected,
            f"Expected HTTP {expected}, received {response.status_code}")
    return response.json()


def snapshot(http, project_url, job_id, source_id):
    project = request(http.get(project_url))
    job = request(http.get(f"{project_url}/jobs/{job_id}"))
    require(job["status"] == "succeeded" and job["provider_key"] == PROVIDER,
            "Expected a successful Transkun job")
    require(job["input"]["input_artifact_id"] == source_id, "Job input changed")
    output_ids = job["output"]["artifact_ids"]
    require(len(set(output_ids)) == len(output_ids) == 2, "Expected two distinct outputs")

    artifacts = {}
    note_count = None
    midi_note_count = None
    for artifact_id in [source_id, *output_ids]:
        endpoint = f"{project_url}/artifacts/{artifact_id}"
        record = request(http.get(endpoint))
        require(record["project_id"] == project["id"] and record["id"] == artifact_id,
                "Artifact identity mismatch")
        require(record["download_url"] == f"{endpoint}/download",
                "Expected a project-scoped download route")
        download = http.get(record["download_url"])
        require(download.status_code == 200 and bool(download.content), "Download failed")
        data = download.content
        require(record["file_size_bytes"] == len(data), "Incorrect artifact byte count")
        kind = record["type"]
        if artifact_id == source_id:
            require(kind == "audio_file" and record["parent_artifact_id"] is None
                    and record["producing_job_id"] is None, "Invalid source lineage")
            require(download.headers.get("content-type", "").startswith("audio/")
                    and data[:4] == b"RIFF" and data[8:12] == b"WAVE", "Invalid source WAV")
            end = len(data) // 2 + 2047
            start = end - 2047
            ranged = http.get(record["download_url"], headers={"Range": f"bytes={start}-{end}"})
            require(ranged.status_code == 206
                    and ranged.headers.get("content-range") == f"bytes {start}-{end}/{len(data)}"
                    and ranged.content == data[start:end + 1], "Source byte-range seek failed")
        else:
            require(record["parent_artifact_id"] == source_id
                    and record["producing_job_id"] == job_id, "Invalid output lineage")
            metadata = record["metadata"]
            require(metadata["model_provider_key"] == PROVIDER and metadata["model_version"],
                    "Missing Transkun provenance")
            if kind == "midi_file":
                midi = MidiFile(file=io.BytesIO(data))
                midi_note_count = sum(
                    event.type == "note_on" and event.velocity > 0
                    for track in midi.tracks for event in track
                )
            if kind == "note_events":
                payload = download.json()
                require(payload["schema_version"] == 1 and payload["notes"]
                        and payload["note_end_semantics"] == "key_release",
                        "Missing versioned Transkun key-release notes")
                note_count = len(payload["notes"])
        artifacts[kind] = (record, hashlib.sha256(data).hexdigest())
    require(artifacts.keys() == {"audio_file", "midi_file", "note_events"},
            "Unexpected output artifact types")
    require(note_count == midi_note_count, "MIDI and note event counts differ")
    return project, job, artifacts, note_count


def run(scratch, options):
    rehearsal = Rehearsal(scratch, options)
    source_media = scratch / "source-media"
    with rehearsal.database("original") as connection:
        rehearsal.command([sys.executable, "-m", "alembic", "-c", ROOT / "alembic.ini",
                           "upgrade", "head"])
        with rehearsal.app(source_media) as http:
            with rehearsal.broker() as redis:
                identity = rehearsal.submit(http, options.fixture)
                queued_at = time.monotonic()
                require(redis.llen("celery") == 1, "Expected one job in the offline worker queue")
            with rehearsal.broker() as redis:
                require(redis.llen("celery") == 1, "Queue did not survive Redis restart")
                with rehearsal.worker(queued_job=True) as worker:
                    peak_rss_kib = rehearsal.wait_for_job(http, worker, *identity[:2])
                    baseline = snapshot(http, *identity)
            print(f"Queued job survived Redis restart and finished in "
                  f"{time.monotonic() - queued_at:.1f}s, sampled worker RSS "
                  f"{peak_rss_kib / 1024:.1f} MiB peak.", flush=True)
        # API and worker have stopped writing. Take the database and media backup together.
        dump = scratch / "database.dump"
        rehearsal.pg("pg_dump", *connection, "-Fc", "-f", dump)
        media_backup = scratch / "media-backup"
        shutil.copytree(source_media, media_backup)
    media_bytes = sum(path.stat().st_size for path in media_backup.rglob("*") if path.is_file())
    print(f"Initial HTTP transcription passed ({baseline[-1]} notes and source Range 206). "
          f"Backup sizes: {dump.stat().st_size} database bytes, {media_bytes} media bytes.",
          flush=True)

    with rehearsal.database("original"):
        with rehearsal.app(source_media) as http, rehearsal.broker(), rehearsal.worker():
            require(snapshot(http, *identity) == baseline, "Readback changed after restart")
    print("Readback matched after PostgreSQL, Redis, API and worker restart.", flush=True)

    source_media.rename(scratch / "offline-media")
    restored_media = scratch / "restored-media"
    shutil.copytree(media_backup, restored_media)
    with rehearsal.database("restored") as connection:
        rehearsal.pg("pg_restore", *connection, "--exit-on-error", "--single-transaction", dump)
        with rehearsal.app(restored_media) as http, rehearsal.broker(), rehearsal.worker():
            require(snapshot(http, *identity) == baseline, "Readback changed after clean restore")
    print("Clean PostgreSQL and relocated media restore matched all HTTP readbacks.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path, help="Short, locally permitted solo-piano audio")
    parser.add_argument("--pg-bin", type=Path, required=True, help="PostgreSQL 17 bin directory")
    parser.add_argument("--caddy", type=Path, help="Caddy binary for the protected entry")
    parser.add_argument("--caddyfile", type=Path, help="Private deployment Caddyfile")
    parser.add_argument("--timeout", type=int, default=600, help="Job wait in seconds")
    parser.add_argument("--keep-failed-run", action="store_true",
                        help="Keep private logs and data if the rehearsal fails")
    options = parser.parse_args()
    require(bool(options.caddy) == bool(options.caddyfile), "Provide both Caddy options or neither")
    if options.caddy:
        options.caddy = options.caddy.resolve(strict=True)
        options.caddyfile = options.caddyfile.resolve(strict=True)
    options.fixture = options.fixture.resolve(strict=True)
    options.pg_bin = options.pg_bin.resolve(strict=True)
    version = subprocess.check_output([options.pg_bin / "postgres", "--version"], text=True)
    require(version.split()[2].split(".")[0] == "17",
            "PostgreSQL 17 is required")
    require(not (ROOT / "backend/.env").exists(),
            "Use a clean checkout without backend/.env to avoid importing local settings")
    require(options.fixture.is_file() and options.timeout > 0, "Invalid fixture or timeout")
    # Short paths stay within the Unix-domain socket name length limit.
    scratch = Path(tempfile.mkdtemp(prefix="musicai-restore-", dir="/tmp"))
    keep = False
    try:
        run(scratch, options)
    except (Exception, KeyboardInterrupt):
        # If PostgreSQL shutdown itself failed, preserve the active cluster for diagnosis.
        keep = options.keep_failed_run or any(scratch.glob("*/postmaster.pid"))
        if keep:
            print(f"Private rehearsal files retained at {scratch}", file=sys.stderr)
        else:
            print("Use --keep-failed-run to retain private service logs on failure.", file=sys.stderr)
        raise
    finally:
        if not keep:
            shutil.rmtree(scratch)


if __name__ == "__main__":
    main()
