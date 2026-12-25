from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import shutil
from uuid import uuid4
import wave

import pytest

from app.services import source_audio_ingest

URL = "/api/recordings"
pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="requires ffmpeg")


def recording(frames=1600):
    audio = BytesIO()
    with wave.open(audio, "wb") as wav:
        wav.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\\x00\\x00" * frames)
    return audio.getvalue()


def test_failed_import_and_parallel_replay(app_client):
    client, storage = app_client
    headers = {"Idempotency-Key": str(uuid4())}

    def upload(data):
        return client.post(URL + "/source-audio", files={"file": ("Take one.wav", data)}, headers=headers)

    assert upload(b"invalid").status_code == 422
    assert client.get("/api/projects").json() == []
    assert client.get(URL).json() == []
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(upload, [recording(), recording()])
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json() == upload(recording()).json()
    assert upload(recording(800)).status_code == 409
    [project] = client.get("/api/projects").json()
    [source] = client.get(URL).json()
    assert source["title"] == project["name"] == "Take one"
    assert source["project_id"] == project["id"] == first.json()["project_id"]
    assert source["artifact_id"] == first.json()["artifact_id"]
    base = f"/api/projects/{project['id']}"
    assert client.get(base + "/jobs").json() == []
    assert client.get(base + "/artifacts/" + source["artifact_id"] + "/download").content.startswith(b"RIFF")
    assert len(list(storage.glob("audio/*"))) == 1


def test_failed_link_does_not_create_empty_project(app_client, monkeypatch):
    client, _ = app_client
    monkeypatch.setenv("MUSICAI_YOUTUBE_IMPORT", "1")

    def fail(*args):
        raise source_audio_ingest.YouTubeDownloadError(502, "Unavailable")

    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", fail)
    response = client.post(URL + "/youtube-audio", json={"video_id": "TV_123-abCD"},
                           headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 502
    assert client.get("/api/projects").json() == []


def test_title_is_saved_with_source(app_client):
    client, _ = app_client
    response = client.post(URL + "/source-audio", params={"title": "  Session 1  "},
                           files={"file": ("take.wav", recording())},
                           headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == 201
    [item] = client.get(URL).json()
    assert item["title"] == "Session 1"
    assert item["filename"] == "take.wav"
    assert client.get(URL, params={"offset": 1}).json() == []
