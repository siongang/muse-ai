"""Download one supported public YouTube recording into caller-owned scratch space."""

from dataclasses import dataclass
from importlib.util import find_spec
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys

from app.audio_engine.converter.audio_converter import MAX_AUDIO_DURATION_SECONDS
from app.core.constants import MAX_FILE_SIZE_BYTES


_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}", re.ASCII)
_MAX_AUDIO_BYTES = min(MAX_FILE_SIZE_BYTES, 50 * 1024 * 1024)
_TIMEOUT_SECONDS = 90
_EXTENSIONS = ("m4a", "webm")
_AUDIO_FORMATS = "/".join(
    f"bestaudio[protocol=https][ext={extension}]" for extension in _EXTENSIONS
)
_METADATA = "metadata.json"
_METADATA_FIELDS = "id,title,duration,availability,live_status,age_limit,ext,acodec,vcodec,filesize"
_UNSUPPORTED = (
    "Couldn’t download this video. Choose a public, non-live YouTube video "
    "up to 30 minutes with downloadable audio, or import an audio file."
)
_UNAVAILABLE = "YouTube importing is unavailable on this server."

# Apply the file ceiling inside the child. preexec_fn is unsafe in a threaded API.
# yt-dlp's size check alone cannot stop a native HTTP download of unknown length.
_LIMITED_YTDLP = """
import resource
import runpy
import sys

limit = int(sys.argv.pop(1))
resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))
runpy.run_module("yt_dlp", run_name="__main__")
"""


@dataclass(frozen=True)
class DownloadedAudio:
    path: Path
    title: str


class YouTubeDownloadError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


def _run_download(video_id: str, directory: Path, node: str) -> int:
    filters = (
        f"id = {video_id} & availability = public & live_status = not_live & "
        f"age_limit = 0 & duration > 0 & duration <= {MAX_AUDIO_DURATION_SECONDS}"
    )
    command = [
        sys.executable, "-I", "-B", "-c", _LIMITED_YTDLP, str(_MAX_AUDIO_BYTES),
        "--ignore-config", "--no-plugin-dirs", "--no-cache-dir",
        "--no-cookies", "--no-cookies-from-browser", "--no-geo-bypass",
        "--no-js-runtimes", "--js-runtimes", f"node:{node}", "--no-remote-components",
        "--use-extractors", "youtube", "--no-playlist", "--match-filters", filters,
        "--socket-timeout", "10", "--retries", "0", "--extractor-retries", "0",
        "--downloader", "native", "--no-allow-unplayable-formats", "--format", _AUDIO_FORMATS,
        "--max-filesize", str(_MAX_AUDIO_BYTES), "--output", "audio.%(ext)s",
        "--no-simulate", "--print-to-file", f"before_dl:%(.{{{_METADATA_FIELDS}}})j", _METADATA,
        "--", f"https://www.youtube.com/watch?v={video_id}",
    ]
    # Do not pass server credentials, proxy settings, or user configuration to the child.
    child_environment = {
        "HOME": str(directory),
        "TMPDIR": str(directory),
        "YTDLP_NO_PLUGINS": "1",
    }
    try:
        child = subprocess.Popen(
            command, cwd=directory, env=child_environment, start_new_session=True,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except OSError:
        raise YouTubeDownloadError(503, _UNAVAILABLE) from None
    try:
        return child.wait(timeout=_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        child.wait()
        raise YouTubeDownloadError(504, "Downloading YouTube audio timed out.") from None


def _regular_size(path: Path) -> int:
    try:
        info = path.lstat()
    except FileNotFoundError:
        return 0
    return info.st_size if stat.S_ISREG(info.st_mode) else 0


def _read_metadata(directory: Path) -> dict:
    path = directory / _METADATA
    if not 0 < _regular_size(path) <= 8192:
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def download_youtube_audio(video_id: str, directory: Path) -> DownloadedAudio:
    """The caller supplies a private, empty directory and owns its cleanup."""
    if not isinstance(video_id, str) or not _VIDEO_ID.fullmatch(video_id):
        raise YouTubeDownloadError(400, "This YouTube video ID is invalid.")

    node = shutil.which("node")
    if os.name != "posix" or not node or not find_spec("yt_dlp") or not find_spec("yt_dlp_ejs"):
        raise YouTubeDownloadError(503, _UNAVAILABLE)

    directory = directory.resolve()
    return_code = _run_download(video_id, directory, str(Path(node).resolve()))
    metadata = _read_metadata(directory)
    declared_size = metadata.get("filesize")
    reached_transfer_ceiling = any(
        _regular_size(directory / f"audio.{extension}.part") >= _MAX_AUDIO_BYTES
        for extension in _EXTENSIONS
    )
    if (isinstance(declared_size, int) and declared_size > _MAX_AUDIO_BYTES) or reached_transfer_ceiling:
        raise YouTubeDownloadError(413, "The YouTube audio exceeds the upload size limit.")

    duration = metadata.get("duration")
    extension = metadata.get("ext")
    audio_codec = metadata.get("acodec")
    if (
        return_code != 0
        or metadata.get("id") != video_id
        or metadata.get("availability") != "public"
        or metadata.get("live_status") != "not_live"
        or metadata.get("age_limit") != 0
        or type(duration) not in (int, float)
        or not 0 < duration <= MAX_AUDIO_DURATION_SECONDS
        or extension not in _EXTENSIONS
        or metadata.get("vcodec") != "none"
        or not isinstance(audio_codec, str)
        or audio_codec in ("", "none")
    ):
        raise YouTubeDownloadError(422, _UNSUPPORTED)

    path = directory / f"audio.{extension}"
    size = _regular_size(path)
    if size > _MAX_AUDIO_BYTES:
        raise YouTubeDownloadError(413, "The YouTube audio exceeds the upload size limit.")
    if not size:
        raise YouTubeDownloadError(422, _UNSUPPORTED)

    title = metadata.get("title")
    if not isinstance(title, str):
        title = ""
    title = "".join(character if character.isprintable() else " " for character in title)
    title = " ".join(title.split())[:255].strip()
    return DownloadedAudio(path, title or "YouTube recording")
