"""Downloader contract tests that make no network requests."""

import json
from pathlib import Path
import signal
import subprocess
import sys

import pytest

from app.services import youtube_download


VIDEO_ID = "piano-clip_"
METADATA = {
    "id": VIDEO_ID,
    "title": "  Piano\npractice\u202e  ",
    "duration": 1800,
    "availability": "public",
    "live_status": "not_live",
    "age_limit": 0,
    "ext": "m4a",
    "acodec": "aac",
    "vcodec": "none",
}


@pytest.fixture
def downloader(monkeypatch):
    monkeypatch.setattr(youtube_download.shutil, "which", lambda command: "/opt/runtime/node")
    monkeypatch.setattr(youtube_download, "find_spec", lambda package: object())

    def download_stub(directory, metadata, *, size=4, exit_code=0, partial=False):
        def run(video_id, cwd, node):
            assert video_id == VIDEO_ID
            assert cwd == directory.resolve()
            assert node == "/opt/runtime/node"
            (cwd / "metadata.json").write_text(json.dumps(metadata), encoding="utf-8")
            if size is not None:
                suffix = ".part" if partial else ""
                with (cwd / f"audio.{metadata['ext']}{suffix}").open("wb") as output:
                    output.truncate(size)
            return exit_code

        monkeypatch.setattr(youtube_download, "_run_download", run)

    return download_stub


@pytest.mark.parametrize("extension", ["m4a", "webm"])
def test_accepts_single_audio_at_size_and_duration_limit(tmp_path, downloader, extension):
    downloader(tmp_path, {**METADATA, "ext": extension}, size=50 * 1024 * 1024)

    result = youtube_download.download_youtube_audio(VIDEO_ID, tmp_path)

    assert result == youtube_download.DownloadedAudio(tmp_path / f"audio.{extension}", "Piano practice")


@pytest.mark.parametrize("video_id", ["", "short", "piano-clip_\n", "https://youtu.be/piano-clip_",
                                        "../pianocli", "piano&clip_", "piano‐clip_"])
def test_rejects_untrusted_ids_before_starting_download(tmp_path, video_id):
    with pytest.raises(youtube_download.YouTubeDownloadError) as failure:
        youtube_download.download_youtube_audio(video_id, tmp_path)

    assert failure.value.status_code == 400


@pytest.mark.parametrize("overrides", [
    {"id": "other-clip_"},
    {"duration": 1801},
    {"duration": None},
    {"duration": True},
    {"availability": "private"},
    {"availability": "unlisted"},
    {"live_status": "is_live"},
    {"live_status": "is_upcoming"},
    {"live_status": "was_live"},
    {"age_limit": 18},
    {"vcodec": "video"},
    {"acodec": "none"},
    {"ext": "mp4"},
])
def test_rejects_unsupported_video_or_format(tmp_path, downloader, overrides):
    downloader(tmp_path, {**METADATA, **overrides})

    with pytest.raises(youtube_download.YouTubeDownloadError) as failure:
        youtube_download.download_youtube_audio(VIDEO_ID, tmp_path)

    assert failure.value.status_code == 422


@pytest.mark.parametrize(("size", "exit_code", "partial", "declared_size", "status"), [
    (None, 0, False, None, 422),
    (0, 0, False, None, 422),
    (4, 1, False, None, 422),
    (None, 1, False, 50 * 1024 * 1024 + 1, 413),
    (50 * 1024 * 1024 + 1, 0, False, None, 413),
    (50 * 1024 * 1024, 1, True, None, 413),
])
def test_rejects_failed_or_oversized_downloads(tmp_path, downloader, size, exit_code, partial, declared_size, status):
    downloader(tmp_path, {**METADATA, "filesize": declared_size}, size=size, exit_code=exit_code, partial=partial)

    with pytest.raises(youtube_download.YouTubeDownloadError) as failure:
        youtube_download.download_youtube_audio(VIDEO_ID, tmp_path)

    assert failure.value.status_code == status


def test_rejects_missing_runtime_without_leaking_node_path(tmp_path, downloader, monkeypatch):
    monkeypatch.setattr(youtube_download, "find_spec", lambda package: None)

    with pytest.raises(youtube_download.YouTubeDownloadError) as failure:
        youtube_download.download_youtube_audio(VIDEO_ID, tmp_path)

    assert failure.value.status_code == 503
    assert str(failure.value) == "YouTube importing is unavailable on this server."


def test_process_uses_isolated_arguments_and_kills_group_on_timeout(tmp_path, monkeypatch):
    class SleepingChild:
        pid = 400

        def wait(self, timeout=None):
            waits.append(timeout)
            if timeout is not None:
                raise subprocess.TimeoutExpired("internal URL with signed query", timeout)

    waits = []
    kills = []

    def open_child(command, **options):
        assert command[:4] == [sys.executable, "-I", "-B", "-c"]
        assert command[5] == str(50 * 1024 * 1024)
        assert command[-2:] == ["--", "https://www.youtube.com/watch?v=piano-clip_"]
        for flag in (
            "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cookies",
            "--no-cookies-from-browser", "--no-geo-bypass", "--no-allow-unplayable-formats",
            "--no-playlist", "--no-js-runtimes",
        ):
            assert flag in command
        assert command[command.index("--use-extractors") + 1] == "youtube"
        assert command[command.index("--js-runtimes") + 1] == "node:/opt/runtime/node"
        assert command[command.index("--max-filesize") + 1] == str(50 * 1024 * 1024)
        assert command[command.index("--downloader") + 1] == "native"
        assert command[command.index("--format") + 1] == (
            "bestaudio[protocol=https][ext=m4a]/bestaudio[protocol=https][ext=webm]"
        )
        assert options == {
            "cwd": tmp_path,
            "env": {"HOME": str(tmp_path), "TMPDIR": str(tmp_path), "YTDLP_NO_PLUGINS": "1"},
            "start_new_session": True,
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
        }
        return SleepingChild()

    monkeypatch.setenv("HTTPS_PROXY", "http://local-credentials@example.test")
    monkeypatch.setattr(subprocess, "Popen", open_child)
    monkeypatch.setattr(youtube_download.os, "killpg", lambda pid, sig: kills.append((pid, sig)))

    with pytest.raises(youtube_download.YouTubeDownloadError) as failure:
        youtube_download._run_download(VIDEO_ID, tmp_path, "/opt/runtime/node")

    assert failure.value.status_code == 504
    assert str(failure.value) == "Downloading YouTube audio timed out."
    assert waits == [90, None]
    assert kills == [(400, signal.SIGKILL)]


@pytest.mark.skipif(sys.platform == "win32", reason="YouTube downloader uses POSIX file-size limits")
def test_subprocess_wrapper_enforces_byte_limit_without_length_metadata(tmp_path):
    # Replace only the optional tool entry point with a stub that keeps writing.
    script = youtube_download._LIMITED_YTDLP.replace(
        'runpy.run_module("yt_dlp", run_name="__main__")',
        'with open("audio.m4a.part", "wb", buffering=0) as audio:\n'
        '    while True:\n'
        '        audio.write(bytes(16_384))',
    )
    maximum = 100_000
    process = subprocess.run(
        [sys.executable, "-I", "-B", "-c", script, str(maximum)],
        cwd=tmp_path, capture_output=True, timeout=5,
    )

    assert process.returncode != 0
    length = Path(tmp_path / "audio.m4a.part").stat().st_size
    assert length == maximum
