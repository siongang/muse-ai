"""
Job submission, persistence, retrieval, and status updates.
"""
import logging
from typing import Any, Dict, List, Optional
from uuid import UUID, uuid4

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.artifacts.schemas import ArtifactType
from app.artifacts.service import ArtifactService, is_generated_midi
from app.capabilities.registry import CapabilityRegistry
from app.models.job import Job
from app.core.constants import DEFAULT_PROVIDERS, JobStatus, JobType
from app.capabilities.provider_catalog import PROVIDERS, TRANSKUN_THRESHOLDS
from app.capabilities.worker_runtime import isolated_workers, provider_queue
from app.services.project_service import ProjectService

logger = logging.getLogger(__name__)


class JobSubmissionError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class JobService:
    """
    Service for job database operations.
    
    Provides methods for creating, retrieving, and updating jobs
    in the database. This service encapsulates all job-related
    database logic.
    """
    
    def __init__(self, db: Session):
        """
        Initialize job service.
        
        Args:
            db: Database session for operations
        """
        self.db = db

    def submit_job(
        self,
        project_id: UUID,
        capability: str,
        source_id: UUID,
        params: dict[str, Any] | None = None,
    ) -> Job:
        """Validate and persist a project job before publishing its ID to the queue."""
        if not ProjectService(self.db).get_project(project_id):
            raise JobSubmissionError("not_found", f"Project {project_id} not found")

        job_type = self.normalize_job_type(capability)
        definition = CapabilityRegistry.get(job_type)
        if definition is None:
            choices = ", ".join(item.name for item in CapabilityRegistry.all())
            raise JobSubmissionError("invalid", f"Invalid job type. Valid: {choices}")
        if definition.status != "available":
            raise JobSubmissionError("unsupported", f"Capability {job_type} is not available")

        source = ArtifactService(self.db).get(source_id)
        if source is None or source.project_id != project_id:
            raise JobSubmissionError("not_found", f"Artifact {source_id} not found in project")
        if job_type == JobType.MIDI_TRANSCRIPTION and source.type not in {
            ArtifactType.AUDIO_FILE, ArtifactType.STEM_AUDIO,
        }:
            raise JobSubmissionError(
                "invalid_input", "MIDI transcription requires an audio_file or stem_audio artifact.",
            )
        if job_type == JobType.STEM_SEPARATION and source.type != ArtifactType.AUDIO_FILE:
            raise JobSubmissionError("invalid_input", "Stem separation requires an audio_file artifact.")

        if job_type == JobType.BAR_TIMING and not is_generated_midi(source):
            raise JobSubmissionError("invalid_input", "Bar timing requires a generated midi_file artifact.")

        validated_params = dict(params or {})
        if definition.job_params_schema is not None:
            validated_params = definition.job_params_schema.model_validate(validated_params).model_dump(
                exclude_none=True
            )

        provider_key = validated_params.get("provider_key") or DEFAULT_PROVIDERS.get(job_type)
        if provider_key is None:
            raise JobSubmissionError("unavailable", f"No provider configured for capability {job_type}")
        provider = PROVIDERS.get((job_type, provider_key))
        if provider is None:
            raise JobSubmissionError(
                "invalid", f"Provider '{provider_key}' not registered for capability '{job_type}'.",
            )
        if not provider.is_available:
            raise JobSubmissionError(
                "unavailable", f"Provider {provider_key} is unavailable; verify its worker is ready",
            )
        if provider_key == "transkun_v2":
            onset, frame = TRANSKUN_THRESHOLDS
            if (validated_params.get("onset_threshold", onset), validated_params.get("frame_threshold", frame)) != (
                onset, frame
            ):
                raise JobSubmissionError("invalid_input", "Transkun uses fixed onset and frame thresholds.")

        from app.tasks.job_tasks import process_audio_job

        job = self.create_job(
            job_id=uuid4(),
            job_type=job_type,
            input_data={"input_artifact_id": str(source.id)},
            params={**validated_params, "provider_key": provider_key},
            project_id=project_id,
        )
        job_id = job.id
        try:
            if isolated_workers():
                process_audio_job.apply_async(args=[str(job_id)], queue=provider_queue(provider_key))
            else:
                process_audio_job.delay(str(job_id))
        except Exception:
            logger.exception("Failed to enqueue job %s", job_id)
            job = self.record_enqueue_failure(job_id) or job
        return job

    def create_job(
        self,
        job_id: UUID,
        job_type: str,
        input_data: Dict[str, Any],
        params: Optional[Dict[str, Any]] = None,
        status: str = JobStatus.QUEUED,
        project_id: UUID = ...,
    ) -> Job:
        """
        Create a new job in the database. Project must exist; project owns the job.

        Args:
            job_id: Unique identifier for the job
            job_type: Type of job (e.g., "stem_separation")
            input_data: Input data dictionary (e.g., {"audio_id": "..."})
            params: Optional parameters dictionary (e.g., {"model": "demucs_v4"})
            status: Initial job status (default: "queued")
            project_id: Project that owns this job (required)

        Returns:
            Created Job object
        """
        normalized_job_type = self.normalize_job_type(job_type)
        job = Job(
            id=job_id,
            type=normalized_job_type,
            input=input_data,
            params=params,
            status=status,
            project_id=project_id,
        )
        self.db.add(job)
        self.db.commit()
        self.db.refresh(job)
        logger.debug(f"Created job: {job_id} with type: {normalized_job_type}, status: {status}")
        return job

    @staticmethod
    def normalize_job_type(job_type: str) -> str:
        alias_map = {
            JobType.MIDI_CONVERSION: JobType.MIDI_TRANSCRIPTION,
        }
        return alias_map.get(job_type, job_type)

    def validate_capability(self, job_type: str) -> str:
        normalized_job_type = self.normalize_job_type(job_type)
        if CapabilityRegistry.get(normalized_job_type) is None:
            raise ValueError(f"Unknown capability: {job_type}")
        return normalized_job_type

    def get_job(self, job_id: UUID) -> Optional[Job]:
        """
        Get a job by ID.
        
        Args:
            job_id: UUID of the job to retrieve
            
        Returns:
            Job object if found, None otherwise
        """
        return self.db.query(Job).filter(Job.id == job_id).first()

    def update_job_status(
        self, 
        job_id: UUID, 
        status: str, 
        error_message: Optional[str] = None,
        progress: Optional[float] = None,
        output: Optional[Dict[str, Any]] = None
    ) -> Optional[Job]:
        """
        Update job status and optionally error message, progress, or output.
        
        Args:
            job_id: UUID of the job to update
            status: New status value
            error_message: Optional error message (typically used when status="failed")
            progress: Optional progress value (0.0 to 1.0)
            output: Optional output data dictionary
            
        Returns:
            Updated Job object if found, None otherwise
        """
        job = self.get_job(job_id)
        if job:
            job.status = status
            if error_message:
                job.error_message = error_message
            if progress is not None:
                job.progress = progress
            if output is not None:
                job.output = output
            self.db.commit()
            self.db.refresh(job)
            logger.debug(f"Updated job {job_id} status to: {status}")
        return job

    def record_enqueue_failure(self, job_id: UUID) -> Optional[Job]:
        """Fail initial publication only if no worker has claimed the job."""
        self.db.execute(
            update(Job)
            .where(Job.id == job_id, Job.status == JobStatus.QUEUED, Job.attempt_count == 0)
            .values(
                status=JobStatus.FAILED,
                error_message="The processing queue could not accept this job.",
            )
        )
        self.db.commit()
        return self.db.get(Job, job_id, populate_existing=True)

    def get_pending_jobs(self) -> List[Job]:
        """
        Get all jobs with "queued" status.
        
        Returns:
            List of Job objects with status="queued"
        """
        return self.db.query(Job).filter(Job.status == JobStatus.QUEUED).all()

    def get_job_by_status(self, status: str) -> List[Job]:
        """
        Get all jobs with a specific status.
        
        Args:
            status: Status value to filter by
            
        Returns:
            List of Job objects with the specified status
        """
        return self.db.query(Job).filter(Job.status == status).all()

    def list_jobs(
        self,
        project_id: UUID,
        status: Optional[str] = None,
        job_type: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
        input_artifact_id: UUID | None = None,
    ) -> List[Job]:
        """List jobs for a project. Newest first. Optional status/type filter."""
        query = self.db.query(Job).filter(Job.project_id == project_id)
        if status:
            query = query.filter(Job.status == status)
        if job_type:
            query = query.filter(Job.type == self.normalize_job_type(job_type))
        if input_artifact_id is not None:
            query = query.filter(Job.input["input_artifact_id"].as_string() == str(input_artifact_id))
        return query.order_by(Job.created_at.desc()).limit(limit).offset(offset).all()
