"""Adapt job submission results for the background processing tools."""
from uuid import UUID

from pydantic import ValidationError

from app.artifacts.service import ArtifactService
from app.services.job_service import JobService, JobSubmissionError


def submit_artifact_job(
    job_service: JobService,
    artifact_service: ArtifactService,
    capability: str,
    input_artifact_id: str,
    params: dict | None = None,
) -> dict:
    try:
        source_id = UUID(input_artifact_id)
    except ValueError:
        return {"status": "failed", "message": "Invalid source artifact ID."}

    source = artifact_service.get(source_id)
    if source is None:
        return {"status": "failed", "message": "Source artifact not found."}

    try:
        job = job_service.submit_job(source.project_id, capability, source_id, params)
    except JobSubmissionError as exc:
        if exc.code in {"unsupported", "unavailable"}:
            return {"status": "unavailable"}
        return {"status": "failed", "message": str(exc)}
    except ValidationError as exc:
        return {"status": "failed", "message": str(exc)}

    job_id = str(job.id)
    return {
        "job_id": job_id,
        "status": job.status,
        "message": job.error_message or f"Use get_job_status('{job_id}') to check progress.",
    }
