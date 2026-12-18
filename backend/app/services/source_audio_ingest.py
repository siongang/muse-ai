"""Persist original and canonical audio through the same project artifact path."""
import logging
import shutil
from http import HTTPStatus
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO
from uuid import UUID, uuid4

from app.artifacts.schemas import ArtifactMetadata, ArtifactType
from app.artifacts.service import ArtifactService
from app.core.constants import AUDIO_EXTENSIONS, MAX_FILE_SIZE_BYTES
from app.schemas.artifact import SourceAudioUploadResponse
from app.services.audio_conversion_service import AudioConversionError, AudioConversionService
from app.services.project_service import ProjectService
from app.services.youtube_download import YouTubeDownloadError, download_youtube_audio
from app.storage.local_storage import LocalStorage
from app.utils.security import sanitize_filename, validate_file_size

logger = logging.getLogger(__name__)


class SourceAudioIngestError(Exception):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


def ingest_source_audio(
    *,
    project_id: UUID,
    file: BinaryIO,
    filename: str,
    file_size: int | None,
    artifact_service: ArtifactService,
    storage: LocalStorage,
    conversion_service: AudioConversionService,
    provenance: dict[str, str] | None = None,
) -> SourceAudioUploadResponse:
    file_ext = Path(filename).suffix.lower()
    if file_ext not in AUDIO_EXTENSIONS:
        raise SourceAudioIngestError(
            HTTPStatus.BAD_REQUEST,
            f"Unsupported file type. Supported: {', '.join(AUDIO_EXTENSIONS)}",
        )
    if file_size and not validate_file_size(file_size):
        raise SourceAudioIngestError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            f"File too large (max {MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB)",
        )

    sanitized_filename = sanitize_filename(filename)
    if file_ext == ".webm" and Path(sanitized_filename).suffix.lower() != file_ext:
        sanitized_filename = "source.webm"
    # The converter writes converted.wav alongside the original audio.
    storage_filename = "source.wav" if sanitized_filename.lower() == "converted.wav" else sanitized_filename
    artifact_id = uuid4()
    upload_dir = None
    published = False
    try:
        upload_dir = storage.audio_path(str(artifact_id))
        original_path = storage.save_audio_file(str(artifact_id), file, storage_filename)
        original_file_size = original_path.stat().st_size
        if original_file_size == 0:
            raise AudioConversionError("The audio file is empty.")
        if not validate_file_size(original_file_size):
            raise SourceAudioIngestError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "File too large")

        conversion = conversion_service.convert_audio_file(audio_id=artifact_id, original_path=original_path)
        converted_path = conversion["converted_path"]
        metadata = conversion["metadata"]
        artifact = artifact_service.create(
            artifact_type=ArtifactType.AUDIO_FILE,
            project_id=project_id,
            storage_path=converted_path,
            metadata=ArtifactMetadata(
                duration_seconds=metadata.get("duration"),
                sample_rate=metadata.get("sample_rate"),
                channels=metadata.get("channels"),
                extra={
                    **(provenance or {}),
                    "filename": sanitized_filename,
                    "original_file_size_bytes": original_file_size,
                    "original_storage_path": str(original_path.relative_to(storage.root)),
                    "original_format": file_ext,
                    "converted_file_path": converted_path,
                },
            ),
            file_size_bytes=(storage.root / converted_path).stat().st_size,
        )
        receipt = SourceAudioUploadResponse(
            artifact_id=artifact.id,
            filename=sanitized_filename,
            project_id=project_id,
            duration=metadata.get("duration"),
            sample_rate=metadata.get("sample_rate"),
            channels=metadata.get("channels"),
            format=file_ext,
        )
        if storage.remote:
            storage.publish_directory(upload_dir, upload_dir.relative_to(storage.root).as_posix())
        # If commit acknowledgment is lost, preserve the published source files.
        published = True
        artifact_service.db.commit()
        return receipt
    except SourceAudioIngestError:
        raise
    except AudioConversionError as exc:
        raise SourceAudioIngestError(HTTPStatus.UNPROCESSABLE_ENTITY, str(exc)) from exc
    except Exception as exc:
        artifact_service.db.rollback()
        logger.exception("Source audio upload failed for %s", artifact_id)
        raise SourceAudioIngestError(
            HTTPStatus.INTERNAL_SERVER_ERROR,
            "Failed to upload source audio. Try again later.",
        ) from exc
    finally:
        if upload_dir is not None and (storage.remote or not published):
            shutil.rmtree(upload_dir, ignore_errors=True)


def ingest_youtube_audio(
    *,
    project_id: UUID,
    video_id: str,
    artifact_service: ArtifactService,
    storage: LocalStorage,
    conversion_service: AudioConversionService,
) -> SourceAudioUploadResponse:
    # Return the connection to the pool before starting the external download.
    with artifact_service.db.begin():
        if ProjectService(artifact_service.db).get_project(project_id) is None:
            raise SourceAudioIngestError(HTTPStatus.NOT_FOUND, f"Project {project_id} not found")

    try:
        with TemporaryDirectory(prefix="musicai-youtube-") as scratch:
            directory = Path(scratch).resolve()
            download = download_youtube_audio(video_id, directory)
            path = download.path.resolve()
            if not path.is_relative_to(directory) or not path.is_file():
                raise SourceAudioIngestError(HTTPStatus.BAD_GATEWAY, "YouTube did not return an audio file.")
            title = "".join(char for char in download.title if char.isprintable()).strip()[:240]
            title = title or "YouTube recording"
            stem = sanitize_filename(title).strip("._-") or f"youtube-{video_id}"
            with path.open("rb") as audio:
                return ingest_source_audio(
                    project_id=project_id,
                    file=audio,
                    filename=f"{stem}{path.suffix.lower()}",
                    file_size=path.stat().st_size,
                    artifact_service=artifact_service,
                    storage=storage,
                    conversion_service=conversion_service,
                    provenance={
                        "source_kind": "youtube",
                        "youtube_video_id": video_id,
                        "youtube_title": title,
                        "downloader": "yt-dlp",
                    },
                )
    except SourceAudioIngestError:
        raise
    except YouTubeDownloadError as exc:
        raise SourceAudioIngestError(exc.status_code, str(exc)) from exc
    except OSError as exc:
        logger.exception("YouTube audio storage failed for project %s", project_id)
        raise SourceAudioIngestError(
            HTTPStatus.INTERNAL_SERVER_ERROR,
            "Couldn't import this YouTube recording. Try again later.",
        ) from exc
