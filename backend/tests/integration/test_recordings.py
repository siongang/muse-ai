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
        wav.writeframes(bytes(2 * frames))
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


def test_library_distinguishes_original_blank_and_mixer(app_client):
    client, _ = app_client
    blank = client.post("/api/projects", json={"name": "Same name"}).json()
    created = client.post(
        URL + "/source-audio?title=Same%20name",
        files={"file": ("take.wav", recording())},
        headers={"Idempotency-Key": str(uuid4())},
    ).json()
    pid = created["project_id"]

    def library():
        return {p["id"]: p["original"] for p in client.get("/api/projects").json()}

    rows = library()
    assert rows[blank["id"]] is None
    assert rows[pid]["artifact_id"] == created["artifact_id"]
    assert rows[pid]["filename"] == "take.wav"
    assert rows[pid]["duration"] == pytest.approx(0.2)
    second = client.post(f"/api/projects/{pid}/artifacts/source-audio", files={"file": ("track.wav", recording())})
    assert second.is_success
    assert library()[pid] is None


def test_retry_blank_and_additional_track(app_client):
    client, _ = app_client
    headers = {"Idempotency-Key": str(uuid4())}
    blank = client.post("/api/projects", json={"name": "Blank"}, headers=headers).json()
    replay = client.post("/api/projects", json={"name": "Blank"}, headers=headers).json()
    assert replay["id"] == blank["id"]
    pid = blank["id"]
    url = f"/api/projects/{pid}/artifacts/source-audio"
    track = {"Idempotency-Key": str(uuid4())}

    def save(data):
        return client.post(url, headers=track, files={"file": ("Take.wav", data)})

    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(save, [recording(), recording()])
    assert a.status_code == b.status_code == 201
    assert a.json() == b.json() == save(recording()).json()
    assert save(recording(800)).status_code == 409
    assert len(client.get(f"/api/projects/{pid}/artifacts").json()) == 1


def test_unsaved_mix_reopens_without_reviving_removed_tracks(app_client):
    client, _ = app_client
    first = client.post(
        URL + "/source-audio", files={"file": ("first.wav", recording())},
        headers={"Idempotency-Key": str(uuid4())},
    ).json()
    project = "/api/projects/" + first["project_id"]
    tree = project + "/tree"
    empty = {"objects": {}, "root_id": None}
    assert client.get(tree).json() == empty
    second = client.post(
        project + "/artifacts/source-audio", files={"file": ("second.wav", recording())},
        headers={"Idempotency-Key": str(uuid4())},
    ).json()

    # Both uploads committed, but the client closed before its first PUT.
    recovered = client.get(tree).json()["objects"]
    assert set(recovered) == {first["artifact_id"], second["artifact_id"]}
    assert recovered[first["artifact_id"]]["name"] == "first.wav"
    assert recovered[second["artifact_id"]]["type"] == "audio"
    assert recovered[second["artifact_id"]]["metadata"]["duration"] == pytest.approx(0.2)
    assert client.put(tree, json=empty).is_success
    assert client.get(tree).json() == empty
