"""Project-scoped artifact endpoints."""
import os
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, Request, UploadFile, status as http_status
from sqlalchemy.orm import Session

from app.artifacts.service import ArtifactService
from app.core.constants import STORAGE_ROOT
from app.db.session import get_db
from app.schemas.artifact import (
    ArtifactMetadataResponse,
    ArtifactResponse,
    SourceAudioUploadResponse,
    RecordingSummary,
    YouTubeAudioRequest,
)
from app.services.audio_conversion_service import AudioConversionService
from app.services.project_service import ProjectService
from app.services.source_audio_ingest import (
    SourceAudioIngestError,
    ingest_source_audio,
    list_recordings,
    recording_id,
    ingest_youtube_audio,
)
from app.storage.local_storage import LocalStorage
from app.storage.durable import get_durable_storage
from app.storage.media_response import media_response

recordings = APIRouter(prefix="/recordings", tags=["recordings"])
router = APIRouter(tags=["project-artifacts"])


def get_artifact_service(db: Session = Depends(get_db)) -> ArtifactService:
    return ArtifactService(db)


def get_project_service(db: Session = Depends(get_db)) -> ProjectService:
    return ProjectService(db)


def get_storage() -> LocalStorage:
    return get_durable_storage(Path(STORAGE_ROOT))


def get_conversion_service() -> AudioConversionService:
    return AudioConversionService(storage_root=Path(STORAGE_ROOT))


def _ensure_project(project_service: ProjectService, project_id: UUID) -> None:
    if not project_service.get_project(project_id):
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Project {project_id} not found",
        )


def _to_response(artifact) -> ArtifactResponse:
    return ArtifactResponse(
        id=artifact.id,
        type=artifact.type,
        project_id=artifact.project_id,
        producing_job_id=artifact.producing_job_id,
        parent_artifact_id=artifact.parent_artifact_id,
        storage_path=artifact.storage_path,
        file_size_bytes=artifact.file_size_bytes,
        metadata=ArtifactMetadataResponse(**(artifact.artifact_metadata or {})),
        download_url=f"/api/projects/{artifact.project_id}/artifacts/{artifact.id}/download",
        created_at=artifact.created_at,
    )


@recordings.get("", response_model=list[RecordingSummary])
def recordings_index(
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    artifact_service: ArtifactService = Depends(get_artifact_service),
):
    return list_recordings(artifact_service, offset, limit)


@recordings.post("/source-audio", response_model=SourceAudioUploadResponse, status_code=http_status.HTTP_201_CREATED)
def create_recording(
    file: UploadFile = File(...),
    idempotency_key: UUID = Header(),
    title: str | None = Query(None, max_length=255),
    artifact_service: ArtifactService = Depends(get_artifact_service),
    storage: LocalStorage = Depends(get_storage),
    conversion_service: AudioConversionService = Depends(get_conversion_service),
):
    try:
        return ingest_source_audio(
            project_id=recording_id(idempotency_key),
            new_project=True,
            title=title,
            file=file.file,
            filename=file.filename or "",
            file_size=file.size,
            artifact_service=artifact_service,
            storage=storage,
            conversion_service=conversion_service,
        )
    except SourceAudioIngestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@recordings.post("/youtube-audio", response_model=SourceAudioUploadResponse, status_code=http_status.HTTP_201_CREATED)
def create_youtube_recording(
    body: YouTubeAudioRequest,
    idempotency_key: UUID = Header(),
    title: str | None = Query(None, max_length=255),
    artifact_service: ArtifactService = Depends(get_artifact_service),
    storage: LocalStorage = Depends(get_storage),
    conversion_service: AudioConversionService = Depends(get_conversion_service),
):
    if os.getenv("MUSICAI_YOUTUBE_IMPORT") != "1":
        raise HTTPException(
            status_code=http_status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YouTube audio import is disabled on this server. Import the original audio or a MIDI file.",
        )
    try:
        return ingest_youtube_audio(
            project_id=recording_id(idempotency_key),
            new_project=True,
            title=title,
            video_id=body.video_id,
            artifact_service=artifact_service,
            storage=storage,
            conversion_service=conversion_service,
        )
    except SourceAudioIngestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/source-audio", response_model=SourceAudioUploadResponse, status_code=http_status.HTTP_201_CREATED)
def upload_source_audio(
    project_id: UUID,
    file: UploadFile = File(...),
    idempotency_key: UUID | None = Header(None),
    artifact_service: ArtifactService = Depends(get_artifact_service),
    project_service: ProjectService = Depends(get_project_service),
    storage: LocalStorage = Depends(get_storage),
    conversion_service: AudioConversionService = Depends(get_conversion_service),
):
    _ensure_project(project_service, project_id)
    try:
        return ingest_source_audio(
            project_id=project_id,
            track_key=idempotency_key,
            file=file.file,
            filename=file.filename or "",
            file_size=file.size,
            artifact_service=artifact_service,
            storage=storage,
            conversion_service=conversion_service,
        )
    except SourceAudioIngestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/youtube-audio", response_model=SourceAudioUploadResponse, status_code=http_status.HTTP_201_CREATED)
def import_youtube_audio(
    project_id: UUID,
    body: YouTubeAudioRequest,
    artifact_service: ArtifactService = Depends(get_artifact_service),
    storage: LocalStorage = Depends(get_storage),
    conversion_service: AudioConversionService = Depends(get_conversion_service),
):
    if os.getenv("MUSICAI_YOUTUBE_IMPORT") != "1":
        raise HTTPException(
            status_code=http_status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="YouTube audio import is disabled on this server. Import the original audio or a MIDI file.",
        )
    try:
        return ingest_youtube_audio(
            project_id=project_id,
            video_id=body.video_id,
            artifact_service=artifact_service,
            storage=storage,
            conversion_service=conversion_service,
        )
    except SourceAudioIngestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("", response_model=list[ArtifactResponse])
def list_project_artifacts(
    project_id: UUID,
    artifact_type: str | None = Query(None),
    parent_artifact_id: UUID | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    artifact_service: ArtifactService = Depends(get_artifact_service),
    project_service: ProjectService = Depends(get_project_service),
):
    _ensure_project(project_service, project_id)
    artifacts = artifact_service.list_for_project_filtered(
        project_id=project_id,
        artifact_type=artifact_type,
        parent_artifact_id=parent_artifact_id,
        limit=limit,
        offset=offset,
    )
    return [_to_response(artifact) for artifact in artifacts]


@router.get("/{artifact_id}", response_model=ArtifactResponse)
def get_project_artifact(
    project_id: UUID,
    artifact_id: UUID,
    artifact_service: ArtifactService = Depends(get_artifact_service),
    project_service: ProjectService = Depends(get_project_service),
):
    _ensure_project(project_service, project_id)
    artifact = artifact_service.get(artifact_id)
    if artifact is None or artifact.project_id != project_id:
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Artifact {artifact_id} not found in project",
        )
    return _to_response(artifact)


@router.get("/{artifact_id}/download")
def download_project_artifact(
    project_id: UUID,
    artifact_id: UUID,
    request: Request,
    artifact_service: ArtifactService = Depends(get_artifact_service),
    project_service: ProjectService = Depends(get_project_service),
):
    _ensure_project(project_service, project_id)
    artifact = artifact_service.get(artifact_id)
    if artifact is None or artifact.project_id != project_id:
        raise HTTPException(status_code=404, detail="Artifact not found in project")
    return media_response(get_storage(), artifact.storage_path, request)
