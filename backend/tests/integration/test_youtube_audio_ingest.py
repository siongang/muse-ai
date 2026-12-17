import shutil
import stat
import wave
from io import BytesIO
from uuid import uuid4

import pytest

from app.core import constants
from app.services import source_audio_ingest
from app.services.youtube_download import DownloadedAudio, YouTubeDownloadError

VIDEO_ID = "TV_123-abCD"


@pytest.fixture
def youtube_project(app_client, monkeypatch):
    monkeypatch.setenv("MUSICAI_YOUTUBE_IMPORT", "1")
    client, storage_root = app_client
    response = client.post("/api/projects", json={"name": "YouTube ingest test"})
    assert response.status_code == 201
    artifacts_url = f"/api/projects/{response.json()['id']}/artifacts"
    return client, storage_root, artifacts_url


def reject_download(video_id, directory):
    pytest.fail("The downloader must not run for a rejected request.")


@pytest.mark.parametrize("flag", [None, "0", "true"])
def test_youtube_import_is_opt_in(youtube_project, monkeypatch, flag):
    client, storage_root, artifacts_url = youtube_project
    if flag is None:
        monkeypatch.delenv("MUSICAI_YOUTUBE_IMPORT")
    else:
        monkeypatch.setenv("MUSICAI_YOUTUBE_IMPORT", flag)
    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", reject_download)
    response = client.post(f"{artifacts_url}/youtube-audio", json={"video_id": VIDEO_ID})
    assert response.status_code == 503
    assert "disabled" in response.json()["detail"]
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


@pytest.mark.parametrize("body", [
    {},
    {"video_id": "https://www.youtube.com/watch?v=TV_123-abCD"},
    {"video_id": "TV_123-abCD\n"},
    {"video_id": "TV_123-abC/"},
    {"video_id": 12345678901},
    {"video_id": VIDEO_ID, "url": "https://example.test"},
])
def test_youtube_import_requires_only_a_strict_video_id(youtube_project, monkeypatch, body):
    client, _, artifacts_url = youtube_project
    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", reject_download)
    assert client.post(f"{artifacts_url}/youtube-audio", json=body).status_code == 422


def test_youtube_import_checks_project_before_network(youtube_project, monkeypatch):
    client, _, _ = youtube_project
    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", reject_download)
    response = client.post(
        f"/api/projects/{uuid4()}/artifacts/youtube-audio",
        json={"video_id": VIDEO_ID},
    )
    assert response.status_code == 404


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is required for real audio conversion")
def test_youtube_import_returns_source_receipt_and_persists_playable_files(youtube_project, monkeypatch):
    client, storage_root, artifacts_url = youtube_project
    original = BytesIO()
    with wave.open(original, "wb") as wav:
        wav.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        wav.writeframes(b"\x00\x00" * 1600)
    directories = []
    checked_sessions = []
    get_project = source_audio_ingest.ProjectService.get_project

    def track_project_lookup(service, project_id):
        project = get_project(service, project_id)
        assert project is not None
        assert service.db.in_transaction()
        checked_sessions.append(service.db)
        return project

    def download(video_id, directory):
        assert video_id == VIDEO_ID
        [session] = checked_sessions
        assert not session.in_transaction()
        assert not list(directory.iterdir())
        assert stat.S_IMODE(directory.stat().st_mode) == 0o700
        directories.append(directory)
        path = directory / "download.wav"
        path.write_bytes(original.getvalue())
        return DownloadedAudio(path, "Piano / Preludes")

    monkeypatch.setattr(source_audio_ingest.ProjectService, "get_project", track_project_lookup)
    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", download)
    response = client.post(f"{artifacts_url}/youtube-audio", json={"video_id": VIDEO_ID})
    assert response.status_code == 201, response.text
    receipt = response.json()
    assert receipt["filename"] == "Piano_Preludes.wav"
    assert receipt["format"] == ".wav"
    assert receipt["duration"] == pytest.approx(0.2)
    assert receipt["sample_rate"] == 44100
    assert receipt["channels"] == 2
    assert len(directories) == 1 and not directories[0].exists()

    [artifact] = client.get(artifacts_url).json()
    assert artifact["id"] == receipt["artifact_id"]
    assert artifact["project_id"] == receipt["project_id"]
    assert artifact["type"] == "audio_file"
    assert artifact["parent_artifact_id"] is None
    assert artifact["producing_job_id"] is None
    extra = artifact["metadata"]["extra"]
    assert extra["filename"] == receipt["filename"]
    assert extra["source_kind"] == "youtube"
    assert extra["youtube_video_id"] == VIDEO_ID
    assert extra["youtube_title"] == "Piano / Preludes"
    assert extra["downloader"] == "yt-dlp"
    assert (storage_root / extra["original_storage_path"]).read_bytes() == original.getvalue()

    audio = client.get(artifact["download_url"])
    assert audio.status_code == 200
    with wave.open(BytesIO(audio.content)) as wav:
        assert (wav.getframerate(), wav.getnchannels()) == (44100, 2)
        assert wav.getnframes() == 8820


def test_youtube_import_cleans_up_failed_download(youtube_project, monkeypatch):
    client, storage_root, artifacts_url = youtube_project
    directories = []

    def download(video_id, directory):
        directories.append(directory)
        (directory / "download.part").write_bytes(b"partial")
        raise YouTubeDownloadError(504, "YouTube audio download timed out.")

    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", download)
    response = client.post(f"{artifacts_url}/youtube-audio", json={"video_id": VIDEO_ID})
    assert response.status_code == 504
    assert response.json()["detail"] == "YouTube audio download timed out."
    assert len(directories) == 1 and not directories[0].exists()
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


@pytest.mark.parametrize("oversize, expected", [(True, 413), (False, 422)])
def test_youtube_import_reuses_ingest_validation_and_cleanup(
    youtube_project, monkeypatch, oversize, expected,
):
    if not oversize and shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg is required for real audio conversion")
    client, storage_root, artifacts_url = youtube_project
    directories = []
    if oversize:
        monkeypatch.setattr(constants, "MAX_FILE_SIZE_BYTES", 1)

    def download(video_id, directory):
        directories.append(directory)
        path = directory / "invalid.wav"
        path.write_bytes(b"invalid audio")
        return DownloadedAudio(path, "Invalid audio")

    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", download)
    response = client.post(f"{artifacts_url}/youtube-audio", json={"video_id": VIDEO_ID})
    assert response.status_code == expected, response.text
    assert len(directories) == 1 and not directories[0].exists()
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


def test_youtube_import_rejects_a_path_outside_its_private_directory(youtube_project, monkeypatch, tmp_path):
    client, _, artifacts_url = youtube_project
    outside = tmp_path / "outside.wav"
    outside.write_bytes(b"outside")

    def download(video_id, directory):
        path = directory / "download.wav"
        path.symlink_to(outside)
        return DownloadedAudio(path, "Outside")

    monkeypatch.setattr(source_audio_ingest, "download_youtube_audio", download)
    response = client.post(f"{artifacts_url}/youtube-audio", json={"video_id": VIDEO_ID})
    assert response.status_code == 502
    assert outside.read_bytes() == b"outside"
    assert client.get(artifacts_url).json() == []
