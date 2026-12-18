"""Test queued delivery through an interrupted worker and persistent Redis restart.

Run only against a disposable Compose project with the initial Transkun worker.
"""
import argparse
import json
import subprocess
import time
from pathlib import Path

import httpx


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--project", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--url", default="http://127.0.0.1:18080")
    args = parser.parse_args()
    report = json.loads(args.report.read_text())
    root = f"/api/projects/{report['project']}"

    def compose(*arguments):
        return subprocess.check_output(
            ["docker", "compose", "-p", args.project, *arguments], text=True
        ).strip()

    def queue_count():
        return int(compose("exec", "-T", "redis", "redis-cli", "LLEN", "provider.transkun_v2"))

    with httpx.Client(base_url=args.url, auth=("tester", args.password), timeout=30) as client:
        def checked(method, path, **kwargs):
            response = client.request(method, path, **kwargs)
            response.raise_for_status()
            return response.json()

        assert queue_count() == 0, "Rehearsal requires an idle dedicated queue"
        compose("kill", "-s", "SIGKILL", "worker")
        try:
            # The worker's expiring lease permits an already-authorized submission
            # while its process is briefly interrupted.
            job = checked("POST", root + "/jobs", json={
                "capability": "midi_transcription",
                "input": {"input_artifact_id": report["source"]},
                "params": {"provider_key": "transkun_v2"},
            })
            job_path = root + "/jobs/" + job["job_id"]
            assert checked("GET", job_path)["status"] == "queued"
            assert queue_count() == 1
            compose("restart", "redis")
            for _ in range(30):
                try:
                    if compose("exec", "-T", "redis", "redis-cli", "ping") == "PONG":
                        break
                except subprocess.CalledProcessError:
                    pass
                time.sleep(1)
            assert queue_count() == 1, "Queued delivery was lost on Redis restart"
            assert checked("GET", job_path)["status"] == "queued"
        finally:
            compose("start", "worker")

        for _ in range(180):
            job = checked("GET", job_path)
            if job["status"] in ("succeeded", "failed"):
                break
            time.sleep(1)
        assert job["status"] == "succeeded", job
        ids = job["output"]["artifact_ids"]
        assert len(ids) == 2 and not set(ids).intersection(item["id"] for item in report["outputs"])
        for artifact_id in ids:
            artifact = checked("GET", root + "/artifacts/" + artifact_id)
            assert artifact["parent_artifact_id"] == report["source"]
            assert artifact["producing_job_id"] == job["job_id"]
            assert artifact["metadata"]["model_provider_key"] == "transkun_v2"
        assert queue_count() == 0
        print(f"Queued job {job['job_id']} survived Redis restart and worker interruption, then published two artifacts.")


if __name__ == "__main__":
    main()
