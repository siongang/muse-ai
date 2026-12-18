"""
Audio file download endpoint for job outputs.

Job outputs (stems, MIDI, etc.) are downloaded by path.
Source uploads and artifact metadata are project-scoped under /api/projects/{project_id}/artifacts.
"""
from fastapi import APIRouter, Depends, HTTPException, Request, status as http_status
from pathlib import Path
import logging

from sqlalchemy.orm import Session

from app.artifacts.service import ArtifactService
from app.core.constants import AUDIO_DIR, JOBS_DIR, JOB_ATTEMPTS_DIR, JOB_RESULTS_DIR, STORAGE_ROOT
from app.db.session import get_db
from app.storage.durable import get_durable_storage
from app.storage.media_response import media_response

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/audio", tags=["audio"])


@router.get("/files/{file_path:path}")
def download_file(file_path: str, request: Request, db: Session = Depends(get_db)):
    """
    Download any file from storage by relative path.
    Used for job outputs (stems, MIDI, etc.). Path is globally unique (e.g. jobs/{job_id}/stems/...).
    """
    logger.debug(f"Download request for file: {file_path}")
    full_path = (Path(STORAGE_ROOT) / file_path).resolve()
    storage_root = Path(STORAGE_ROOT).resolve()
    try:
        relative_path = full_path.relative_to(storage_root)
    except ValueError:
        logger.warning(f"Path traversal attempt: {file_path}")
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="Invalid file path",
        )
    parts = relative_path.parts
    if len(parts) >= 3 and parts[0] == JOBS_DIR:
        hidden = parts[2] == JOB_ATTEMPTS_DIR
        unregistered = parts[2] == JOB_RESULTS_DIR and not ArtifactService(db).has_storage_path(str(relative_path))
        if hidden or unregistered:
            raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="File not found")
    if parts and parts[0] == AUDIO_DIR and not ArtifactService(db).has_source_storage_path(str(relative_path)):
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="File not found")
    media_type = "application/octet-stream"
    if full_path.suffix.lower() in [".mp3", ".wav", ".flac", ".ogg", ".m4a"]:
        media_type = "audio/mpeg"
    elif full_path.suffix.lower() in [".mid", ".midi"]:
        media_type = "audio/midi"
    elif full_path.suffix.lower() == ".csv":
        media_type = "text/csv"
    return media_response(get_durable_storage(storage_root), str(relative_path), request, media_type)
