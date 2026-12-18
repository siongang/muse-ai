"""Verify real inference and artifact readback with all three CPU workers online."""
import argparse
import hashlib
import io
import json
import subprocess
import time
from pathlib import Path

import httpx
from mido import MidiFile


PROVIDERS = (
    ("midi_transcription", "transkun_v2"),
    ("midi_transcription", "basic_pitch_v2"),
    ("stem_separation", "demucs_htdemucs"),
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:18080")
    parser.add_argument("--password", required=True)
    parser.add_argument("--source", type=Path, required=True, help="Permitted solo piano audio")
    parser.add_argument("--mixed-source", type=Path, help="Optional permitted mixed audio for Demucs")
    parser.add_argument("--timeout", type=int, default=600, help="Seconds to wait per job")
    parser.add_argument("--parallel", action="store_true", help="Submit all three jobs before waiting")
    args = parser.parse_args()

    with httpx.Client(base_url=args.url, auth=("tester", args.password), timeout=190) as client:
        def checked(method, path, **kwargs):
            response = client.request(method, path, **kwargs)
            response.raise_for_status()
            return response

        for capability, provider in PROVIDERS:
            choices = checked("GET", f"/api/capabilities/{capability}/providers").json()
            assert any(choice["provider_key"] == provider and choice["is_available"] for choice in choices), choices

        project = checked("POST", "/api/projects", json={"name": "All-model worker smoke"}).json()["id"]
        root = f"/api/projects/{project}"

        def upload(path):
            with path.open("rb") as audio:
                receipt = checked("POST", root + "/artifacts/source-audio", files={"file": (path.name, audio)}).json()
            return receipt["artifact_id"]

        piano_id = upload(args.source)
        mixed_id = upload(args.mixed_source) if args.mixed_source else piano_id

        def submit(capability, provider):
            source_id = mixed_id if capability == "stem_separation" else piano_id
            started = time.monotonic()
            job = checked("POST", root + "/jobs", json={
                "capability": capability,
                "input": {"input_artifact_id": source_id},
                "params": {"provider_key": provider},
            }).json()
            assert job["provider_key"] == provider
            return job["job_id"], source_id, capability, provider, started

        def read_result(submission):
            job_id, source_id, capability, provider, started = submission
            deadline = time.monotonic() + args.timeout
            while True:
                job = checked("GET", root + "/jobs/" + job_id).json()
                if job["status"] in {"succeeded", "failed"} or time.monotonic() >= deadline:
                    break
                time.sleep(1)
            assert job["status"] == "succeeded", job
            outputs = []
            for artifact_id in job["output"]["artifact_ids"]:
                path = root + "/artifacts/" + artifact_id
                record = checked("GET", path).json()
                data = checked("GET", path + "/download").content
                metadata = record["metadata"]
                assert record["parent_artifact_id"] == source_id
                assert record["producing_job_id"] == job_id
                assert metadata["model_provider_key"] == provider
                assert metadata["model_version"]
                assert data
                if record["type"] == "midi_file":
                    midi = MidiFile(file=io.BytesIO(data))
                    assert any(msg.type == "note_on" and msg.velocity > 0 for track in midi.tracks for msg in track)
                elif record["type"] == "note_events":
                    # The same versioned note events contract is shared by both MIDI models.
                    notes = json.loads(data)
                    assert notes["schema_version"] == 1 and notes["notes"]
                elif record["type"] == "stem_audio":
                    probe = subprocess.run([
                        "docker", "compose", "exec", "-T", "api", "ffprobe",
                        "-v", "error", "-show_entries", "stream=codec_type,sample_rate",
                        "-of", "json", "pipe:0",
                    ], input=data, capture_output=True, check=True)
                    assert any(stream["codec_type"] == "audio" and int(stream["sample_rate"]) > 0
                               for stream in json.loads(probe.stdout)["streams"])
                outputs.append({
                    "id": artifact_id, "type": record["type"], "bytes": len(data),
                    "sha256": hashlib.sha256(data).hexdigest(), "metadata": metadata,
                })
            if capability == "stem_separation":
                assert len(outputs) == 4
                assert {item["type"] for item in outputs} == {"stem_audio"}
                assert {item["metadata"]["stem_name"] for item in outputs} == {"vocals", "drums", "bass", "other"}
            else:
                assert len(outputs) == 2 and {item["type"] for item in outputs} == {"midi_file", "note_events"}
            return {"provider": provider, "job": job_id, "source": source_id,
                    "elapsed_seconds": round(time.monotonic() - started, 2), "outputs": outputs}

        submissions = [submit(*item) for item in PROVIDERS] if args.parallel else (submit(*item) for item in PROVIDERS)
        for submission in submissions:
            print(json.dumps({"project": project, **read_result(submission)}, indent=2), flush=True)


if __name__ == "__main__":
    main()
