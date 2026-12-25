"""Persist original and canonical audio through the same project artifact path."""
import hashlib
import logging
import shutil
from http import HTTPStatus
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO
from uuid import UUID, uuid4, uuid5

from sqlalchemy.exc import IntegrityError

from app.artifacts.schemas import ArtifactMetadata, ArtifactType
from app.artifacts.service import ArtifactService
from app.core.constants import AUDIO_EXTENSIONS, MAX_FILE_SIZE_BYTES
from app.models.artifact import Artifact
from app.models.project import Project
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


def recording_id(key: UUID) -> UUID:
    return uuid5(UUID("f836527a-cf8d-409a-b930-6f799b83d03f"), str(key))


def existing_recording(service: ArtifactService, project_id: UUID, fingerprint: str):
    with service.db.begin():
        project = service.db.get(Project, project_id)
        if project is None:
            return None
        for artifact in service.db.query(Artifact).filter_by(
            project_id=project_id, type=ArtifactType.AUDIO_FILE.value, parent_artifact_id=None,
        ):
            metadata = artifact.artifact_metadata or {}
            extra = metadata.get("extra") or {}
            if extra.get("import_fingerprint") == fingerprint:
                return SourceAudioUploadResponse(
                    project_id=project_id, artifact_id=artifact.id, filename=extra["filename"],
                    duration=metadata.get("duration_seconds"), sample_rate=metadata.get("sample_rate"),
                    channels=metadata.get("channels"), format=extra.get("original_format"),
                )
        raise SourceAudioIngestError(HTTPStatus.CONFLICT, "This import key already belongs to another recording.")


def _track_receipt(service: ArtifactService, project_id: UUID, track_id: UUID, fingerprint: str):
    track = service.get(track_id)
    if track is None:
        return None
    metadata = track.artifact_metadata or {}
    extra = metadata.get("extra") or {}
    if track.project_id != project_id or extra.get("track_fingerprint") != fingerprint:
        raise SourceAudioIngestError(HTTPStatus.CONFLICT, "This track key already belongs to another upload.")
    return SourceAudioUploadResponse(
        project_id=project_id, artifact_id=track.id, filename=extra["filename"],
        duration=metadata.get("duration_seconds"), sample_rate=metadata.get("sample_rate"),
        channels=metadata.get("channels"), format=extra.get("original_format"),
    )


def list_recordings(service: ArtifactService, offset: int, limit: int):
    rows = (service.db.query(Project, Artifact)
            .join(Artifact, Project.id == Artifact.project_id)
            .filter(Artifact.type == ArtifactType.AUDIO_FILE.value,
                    Artifact.parent_artifact_id.is_(None), Artifact.producing_job_id.is_(None))
            .order_by(Artifact.created_at.desc(), Artifact.id.desc())
            .offset(offset).limit(limit).all())
    return [dict(project_id=project.id, artifact_id=source.id, title=project.name,
                 created_at=source.created_at, filename=((source.artifact_metadata or {}).get("extra") or {}).get("filename"))
            for project, source in rows]


def ingest_source_audio(
    *,
    project_id: UUID,
    file: BinaryIO,
    filename: str,
    file_size: int | None,
    artifact_service: ArtifactService,
    storage: LocalStorage,
    conversion_service: AudioConversionService,
    new_project: bool = False,
    track_key: UUID | None = None,
    title: str | None = None,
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

    # Give each additional track its own DB identity. Staging paths stay unique
    # per attempt so a losing concurrent delivery cannot remove the winner's files.
    track_id = uuid5(project_id, f"track:{track_key}") if track_key else None
    if new_project or track_id:
        video_id = (provenance or {}).get("youtube_video_id")
        if video_id:
            fingerprint = f"youtube:{video_id}"
        else:
            digest = hashlib.sha256(filename.encode() + b"\0")
            for chunk in iter(lambda: file.read(1024 * 1024), b""):
                digest.update(chunk)
            file.seek(0)
            fingerprint = digest.hexdigest()
            if track_id:
                previous = _track_receipt(artifact_service, project_id, track_id, fingerprint)
                provenance = {"track_fingerprint": fingerprint}
            else:
                previous = existing_recording(artifact_service, project_id, fingerprint)
            if previous:
                return previous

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
        if new_project:
            title = ((title or "").strip() or (provenance or {}).get("youtube_title")
                     or Path(filename).stem.strip() or "Recording")
            provenance = {**(provenance or {}), "import_fingerprint": fingerprint, "recording_title": title[:255]}
            # Only take a database connection once conversion has succeeded. The
            # project PK serializes simultaneous deliveries before publication.
            artifact_service.db.add(Project(id=project_id, name=title[:255]))
            try:
                artifact_service.db.flush()
            except IntegrityError:
                artifact_service.db.rollback()
                previous = existing_recording(artifact_service, project_id, fingerprint)
                if previous:
                    return previous
                raise
        artifact = artifact_service.create(
            artifact_id=track_id,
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
    except IntegrityError:
        artifact_service.db.rollback()
        if track_id:
            previous = _track_receipt(artifact_service, project_id, track_id, fingerprint)
            if previous:
                return previous
        raise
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
    new_project: bool = False,
    title: str | None = None,
    artifact_service: ArtifactService,
    storage: LocalStorage,
    conversion_service: AudioConversionService,
) -> SourceAudioUploadResponse:
    # Return the connection to the pool before starting the external download.
    if new_project:
        previous = existing_recording(artifact_service, project_id, f"youtube:{video_id}")
        if previous:
            return previous
    else:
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
            video_title = "".join(char for char in download.title if char.isprintable()).strip()[:240]
            video_title = video_title or "YouTube recording"
            stem = sanitize_filename(video_title).strip("._-") or f"youtube-{video_id}"
            with path.open("rb") as audio:
                return ingest_source_audio(
                    project_id=project_id,
                    file=audio,
                    filename=f"{stem}{path.suffix.lower()}",
                    file_size=path.stat().st_size,
                    artifact_service=artifact_service,
                    storage=storage,
                    conversion_service=conversion_service,
                    new_project=new_project,
                    title=title,
                    provenance={
                        "source_kind": "youtube",
                        "youtube_video_id": video_id,
                        "youtube_title": video_title,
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
