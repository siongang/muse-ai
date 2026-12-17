"""
Project-scoped job endpoints.

Projects OWN jobs. Job creation and listing require project_id in the URL.
Correct route: POST /projects/{project_id}/jobs (not POST /jobs).
"""
from fastapi import APIRouter, Depends, HTTPException, Query, status as http_status
from pydantic import ValidationError
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID

from app.db.session import get_db
from app.core.constants import DEFAULT_PROVIDERS
from app.services.job_service import JobService, JobSubmissionError
from app.services.project_service import ProjectService
from app.schemas.job import JobResponse, JobCreate


router = APIRouter(tags=["project-jobs"])


def _serialize_validation_errors(exc: ValidationError) -> list[dict]:
    serialized: list[dict] = []
    for error in exc.errors():
        item = dict(error)
        ctx = item.get("ctx")
        if ctx:
            item["ctx"] = {key: str(value) for key, value in ctx.items()}
        serialized.append(item)
    return serialized


def _build_job_response(job) -> JobResponse:
    provider_key = (job.params or {}).get("provider_key") or DEFAULT_PROVIDERS.get(job.type)
    return JobResponse(
        job_id=job.id,
        capability=job.type,
        provider_key=provider_key,
        status=job.status,
        project_id=job.project_id,
        input=job.input,
        params=job.params,
        output=job.output,
        progress=job.progress,
        error_message=job.error_message,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


def get_job_service(db: Session = Depends(get_db)) -> JobService:
    return JobService(db)


def get_project_service(db: Session = Depends(get_db)) -> ProjectService:
    return ProjectService(db)


def _ensure_project(project_service: ProjectService, project_id: UUID) -> None:
    if not project_service.get_project(project_id):
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Project {project_id} not found",
        )


@router.post("", response_model=JobResponse, status_code=http_status.HTTP_201_CREATED)
def create_project_job(
    project_id: UUID,
    body: JobCreate,
    job_service: JobService = Depends(get_job_service),
):
    """Create a job from an artifact in the same project."""
    try:
        job = job_service.submit_job(
            project_id, body.requested_capability, body.input.input_artifact_id, body.params,
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=_serialize_validation_errors(exc),
        ) from exc
    except JobSubmissionError as exc:
        status_by_code = {
            "not_found": http_status.HTTP_404_NOT_FOUND,
            "invalid": http_status.HTTP_400_BAD_REQUEST,
            "invalid_input": http_status.HTTP_422_UNPROCESSABLE_CONTENT,
            "unsupported": http_status.HTTP_501_NOT_IMPLEMENTED,
            "unavailable": http_status.HTTP_503_SERVICE_UNAVAILABLE,
        }
        raise HTTPException(status_code=status_by_code[exc.code], detail=str(exc)) from exc
    return _build_job_response(job)


@router.get("", response_model=List[JobResponse])
def list_project_jobs(
    project_id: UUID,
    status: Optional[str] = Query(None),
    job_type: Optional[str] = Query(None),
    input_artifact_id: UUID | None = Query(None),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    job_service: JobService = Depends(get_job_service),
    project_service: ProjectService = Depends(get_project_service),
):
    """List jobs for a project. Newest first."""
    _ensure_project(project_service, project_id)
    jobs = job_service.list_jobs(
        project_id=project_id,
        status=status,
        job_type=job_type,
        input_artifact_id=input_artifact_id,
        limit=limit,
        offset=offset,
    )
    return [_build_job_response(job) for job in jobs]


@router.get("/{job_id}", response_model=JobResponse)
def get_project_job(
    project_id: UUID,
    job_id: UUID,
    job_service: JobService = Depends(get_job_service),
    project_service: ProjectService = Depends(get_project_service),
):
    """Get a job. Job must belong to the project."""
    _ensure_project(project_service, project_id)
    job = job_service.get_job(job_id)
    if not job or job.project_id != project_id:
        raise HTTPException(
            status_code=http_status.HTTP_404_NOT_FOUND,
            detail=f"Job {job_id} not found in project",
        )
    return _build_job_response(job)
