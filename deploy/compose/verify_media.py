"""Read back the same durable project and artifact identities after a restart or restore."""
import argparse
import hashlib
import json
from pathlib import Path

import httpx


def verify(report, url, password):
    with httpx.Client(base_url=url, auth=("tester", password), timeout=190) as client:
        def read(path, **kwargs):
            response = client.get(path, **kwargs)
            response.raise_for_status()
            return response

        root = f"/api/projects/{report['project']}"
        assert read(root).json()["id"] == report["project"]
        job = read(root + "/jobs/" + report["job"]).json()
        assert job["status"] == "succeeded"
        assert set(job["output"]["artifact_ids"]) == {item["id"] for item in report["outputs"]}

        source_path = root + "/artifacts/" + report["source"]
        source_record = read(source_path).json()
        original = source_record["metadata"]["extra"]["original_storage_path"]
        if "original_sha256" in report:
            assert hashlib.sha256(read("/api/audio/files/" + original).content).hexdigest() == report["original_sha256"]
        source = read(source_path + "/download").content
        assert hashlib.sha256(source).hexdigest() == report["source_sha256"]
        part = read(source_path + "/download", headers={"Range": "bytes=48-79"})
        assert part.status_code == 206 and part.content == source[48:80]
        for expected in report["outputs"]:
            path = root + "/artifacts/" + expected["id"]
            record = read(path).json()
            assert record["id"] == expected["id"]
            assert record["parent_artifact_id"] == report["source"]
            assert record["producing_job_id"] == report["job"]
            assert record["type"] == expected["type"]
            assert record["metadata"] == expected["metadata"]
            assert hashlib.sha256(read(path + "/download").content).hexdigest() == expected["sha256"]
    print(f"Verified project {report['project']}, source, job and all derived artifacts.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--url", default="http://127.0.0.1:18080")
    parser.add_argument("--password", required=True)
    args = parser.parse_args()
    verify(json.loads(args.report.read_text()), args.url, args.password)
