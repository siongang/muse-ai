"""Exercise a running private stack using an authored or explicitly supplied WAV."""
import argparse
import hashlib
import io
import json
import math
import struct
import time
import wave
from pathlib import Path

import httpx
from mido import MidiFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:18080")
    parser.add_argument("--password")
    parser.add_argument("--source", type=Path, help="Optional authorized WAV fixture")
    parser.add_argument("--require-notes", action="store_true", help="Require the supplied piano fixture to contain detected notes")
    args = parser.parse_args()
    auth = ("tester", args.password) if args.password else None
    source = io.BytesIO()
    with wave.open(source, "wb") as wav:
        wav.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
        wav.writeframes(b"".join(
            struct.pack("<h", int(7000 * math.sin(2 * math.pi * 261.63 * i / 22050)))
            for i in range(44100)
        ))
    audio = args.source.read_bytes() if args.source else source.getvalue()
    with httpx.Client(base_url=args.url, auth=auth, timeout=190) as client:
        def checked(method, path, **kwargs):
            response = client.request(method, path, **kwargs)
            response.raise_for_status()
            return response

        providers = checked("GET", "/api/capabilities/midi_transcription/providers").json()
        assert any(p["provider_key"] == "transkun_v2" and p["is_available"] for p in providers)
        project = checked("POST", "/api/projects", json={"name": "Portable smoke"}).json()["id"]
        root = f"/api/projects/{project}"
        receipt = checked("POST", root + "/artifacts/source-audio",
                          files={"file": ("authored.wav", audio, "audio/wav")}).json()
        source_id = receipt["artifact_id"]
        source_path = root + f"/artifacts/{source_id}"
        original = checked("GET", source_path).json()["metadata"]["extra"]["original_storage_path"]
        assert checked("GET", "/api/audio/files/" + original).content == audio
        full = checked("GET", source_path + "/download").content
        part = checked("GET", source_path + "/download", headers={"Range": "bytes=48-79"})
        assert part.status_code == 206 and part.content == full[48:80]
        assert checked("GET", source_path + "/waveform").json()["artifact_id"] == source_id

        start = time.monotonic()
        job = checked("POST", root + "/jobs", json={
            "capability": "midi_transcription", "input": {"input_artifact_id": source_id},
            "params": {"provider_key": "transkun_v2"},
        }).json()
        job_path = root + "/jobs/" + job["job_id"]
        for _ in range(180):
            job = checked("GET", job_path).json()
            if job["status"] in ("succeeded", "failed"):
                break
            time.sleep(1)
        assert job["status"] == "succeeded", job
        outputs = []
        for artifact_id in job["output"]["artifact_ids"]:
            path = root + "/artifacts/" + artifact_id
            artifact = checked("GET", path).json()
            data = checked("GET", path + "/download").content
            assert artifact["parent_artifact_id"] == source_id
            assert artifact["producing_job_id"] == job["job_id"]
            assert artifact["metadata"]["model_provider_key"] == "transkun_v2"
            if artifact["type"] == "midi_file":
                assert MidiFile(file=io.BytesIO(data)).tracks
            else:
                payload = json.loads(data)
                assert payload["schema_version"] == 1
                if args.require_notes:
                    assert payload["notes"], "Piano fixture produced no notes"
            outputs.append({"id": artifact_id, "type": artifact["type"],
                            "sha256": hashlib.sha256(data).hexdigest(), "metadata": artifact["metadata"]})
        assert {item["type"] for item in outputs} == {"midi_file", "note_events"}
        print(json.dumps({"project": project, "source": source_id, "job": job["job_id"],
                          "elapsed_seconds": round(time.monotonic() - start, 2),
                          "source_sha256": hashlib.sha256(full).hexdigest(),
                          "original_sha256": hashlib.sha256(audio).hexdigest(), "outputs": outputs}, indent=2))


if __name__ == "__main__":
    main()
