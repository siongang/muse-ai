"""Time actual lost-delivery and worker-crash recovery on a disposable CI stack."""
import argparse
import json
from pathlib import Path
import subprocess
import time
from uuid import UUID

import httpx

QUEUE = "provider.transkun_v2"


def rehearse(project, report, client):
    if not project.startswith("musicai-ci-"):
        raise ValueError("Requires an isolated musicai-ci- Compose project")

    def compose(*args):
        return subprocess.check_output(["docker", "compose", "-p", project, *args], text=True).strip()

    def redis(*args):
        return compose("exec", "-T", "redis", "redis-cli", "--raw", *args)

    def attempt(job_id):
        return compose("exec", "-T", "postgres", "psql", "-U", "musicai", "-Atc",
                       f"SELECT attempt_count FROM jobs WHERE id='{UUID(job_id)}'")

    root = f"/api/projects/{report['project']}"

    def get(path):
        return client.get(root + path).raise_for_status().json()

    def submit():
        return client.post(root + "/jobs", json={
            "capability": "midi_transcription", "input": {"input_artifact_id": report["source"]},
            "params": {"provider_key": "transkun_v2"},
        }).raise_for_status().json()["job_id"]

    def verify(job_id, start, expected):
        resumed = None
        while time.monotonic() - start < 240:
            job = get("/jobs/" + job_id)
            elapsed = time.monotonic() - start
            assert job["status"] != "failed", job
            if resumed is None and job["status"] in ("running", "succeeded") and attempt(job_id) == expected:
                resumed = time.monotonic() - start
                print(f"Job {job_id} entered attempt {expected} by {resumed:.2f}s", flush=True)
            if job["status"] == "succeeded":
                break
            time.sleep(0.5)
        else:
            raise TimeoutError(job_id)
        assert resumed is not None and resumed <= 120, (job_id, resumed)
        assert attempt(job_id) == expected
        ids = job["output"]["artifact_ids"]
        artifacts = [a for a in get("/artifacts") if a["producing_job_id"] == job_id]
        assert len(artifacts) == len(ids) == 2
        assert {a["id"] for a in artifacts} == set(ids)
        assert {a["type"] for a in artifacts} == {"midi_file", "note_events"}
        for artifact in artifacts:
            assert artifact["parent_artifact_id"] == report["source"]
            assert artifact["metadata"]["model_provider_key"] == "transkun_v2"
            data = client.get(root + "/artifacts/" + artifact["id"] + "/download").raise_for_status()
            if artifact["type"] == "midi_file":
                assert data.content.startswith(b"MThd")
            else:
                assert data.json()["notes"]
        print(f"Job {job_id} completed by {elapsed:.2f}s with one output pair", flush=True)

    assert redis("LLEN", QUEUE) == "0"
    # Leave a short window of worker readiness so the API accepts a real job.
    compose("stop", "-t", "0", "worker")
    try:
        job_id = submit()
        assert get("/jobs/" + job_id)["status"] == "queued"
        message = redis("LINDEX", QUEUE, "0")
        assert redis("LLEN", QUEUE) == "1" and job_id in json.loads(message)["headers"]["argsrepr"]
        start = time.monotonic()
        removed = redis("LPOP", QUEUE)
        assert removed == message
        assert redis("LLEN", QUEUE) == "0"
        print(f"Removed the only queued delivery for {job_id}", flush=True)
    finally:
        compose("up", "--no-build", "--no-deps", "-d", "worker")
    verify(job_id, start, "1")

    job_id = submit()
    for _ in range(100):
        if get("/jobs/" + job_id)["status"] == "running":
            break
        time.sleep(0.1)
    time.sleep(2)
    assert attempt(job_id) == "1" and get("/jobs/" + job_id)["status"] == "running"
    start = time.monotonic()
    compose("kill", "-s", "SIGKILL", "worker")
    print(f"Killed the worker during inference for {job_id}", flush=True)
    # A deliberate Docker kill can suppress restart policies. Supply a replacement
    # as the orchestrator would, without touching the job, broker or lease.
    compose("up", "--no-build", "--no-deps", "-d", "worker")
    verify(job_id, start, "2")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--project", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--url", default="http://127.0.0.1:18080")
    args = parser.parse_args()
    with httpx.Client(base_url=args.url, auth=("tester", args.password), timeout=30) as client:
        rehearse(args.project, json.loads(args.report.read_text()), client)
