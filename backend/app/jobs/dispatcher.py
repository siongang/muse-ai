"""Claim jobs, run capability handlers, and publish a fenced result."""
import logging
import os
from pathlib import Path
import shutil
from uuid import UUID

from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.artifacts.schemas import ArtifactType
from app.artifacts.service import ArtifactService, is_generated_midi
from app.capabilities.duet_runtime import duet_available
from app.capabilities.worker_runtime import isolated_workers, worker_available
from app.capabilities.registry import CapabilityRegistry
from app.core.constants import (
    DEFAULT_PROVIDERS, JOB_ATTEMPTS_DIR, JOB_RESULTS_DIR, JOBS_DIR, JobStatus, JobType, STORAGE_ROOT,
)
from app.jobs.claims import JobClaims, MAX_ATTEMPTS
from app.jobs.handlers.bar_timing import handle_bar_timing
from app.jobs.handlers.midi_transcription import handle_midi_transcription
from app.jobs.handlers.stem_separation import handle_stem_separation
from app.jobs.outputs import OutputFile
from app.jobs.recovery import renew_while_running
from app.models.job import Job
from app.providers.registry import ProviderRegistry, initialize_provider_registry
from app.services.job_service import JobService
from app.storage.durable import get_durable_storage

logger = logging.getLogger(__name__)

TRANSIENT_FAILURES = (ConnectionError, TimeoutError, OperationalError, SoftTimeLimitExceeded)


class JobDispatcher:
    def __init__(self, db: Session):
        self.db = db
        self.claims = JobClaims(db)
        self.artifacts = ArtifactService(db)
        self.storage = get_durable_storage(Path(STORAGE_ROOT))

    def dispatch(self, job_id: UUID) -> dict:
        attempt_id = self.claims.claim(job_id)
        if attempt_id is None:
            return self._current_result(job_id)

        with renew_while_running(job_id, attempt_id):
            return self._execute(job_id, attempt_id)

    def _execute(self, job_id: UUID, attempt_id: UUID) -> dict:
        scratch = self.storage.root / JOBS_DIR / str(job_id) / JOB_ATTEMPTS_DIR / str(attempt_id)
        job = self.db.get(Job, job_id, populate_existing=True)
        if job is None:
            return self._current_result(job_id)
        if job.attempt_id != attempt_id:
            return self._current_result(job_id)
        attempt_count = job.attempt_count
        try:
            files, source_id, project_id = self._run_handler(job, scratch / "work")
            return self._publish(job_id, attempt_id, scratch, files, source_id, project_id)
        except Exception as exc:
            self.db.rollback()
            logger.exception("Job %s attempt %s failed", job_id, attempt_id)
            retry = isinstance(exc, TRANSIENT_FAILURES) and attempt_count < MAX_ATTEMPTS
            status = JobStatus.QUEUED if retry else JobStatus.FAILED
            changed = self.claims.fence(
                job_id, attempt_id, status=status, attempt_id=None, lease_expires_at=None,
                error_message=str(exc),
            )
            self.db.commit()
            if not changed:
                return self._current_result(job_id)
            return {"status": status, "error": str(exc)}
        finally:
            shutil.rmtree(scratch, ignore_errors=True)

    def _current_result(self, job_id: UUID) -> dict:
        job = self.db.get(Job, job_id, populate_existing=True)
        if job is None:
            return {"status": JobStatus.FAILED, "error": f"Job {job_id} not found"}
        if job.status == JobStatus.SUCCEEDED:
            return {"status": JobStatus.SUCCEEDED, "output_artifact_ids": (job.output or {}).get("artifact_ids", [])}
        if job.status == JobStatus.FAILED:
            return {"status": JobStatus.FAILED, "error": job.error_message}
        return {"status": job.status}

    def _run_handler(self, job: Job, work: Path) -> tuple[list[OutputFile], UUID, UUID]:
        capability = job.type
        definition = CapabilityRegistry.get(capability)
        if definition is None or definition.status != "available":
            raise ValueError(f"Capability '{capability}' has no registered provider")
        params = job.params or {}
        provider_key = params.get("provider_key") or DEFAULT_PROVIDERS.get(capability)
        if provider_key is None:
            raise ValueError(f"No provider configured for capability '{capability}'")

        if isolated_workers() and os.environ.get("MUSICAI_WORKER_PROVIDER") != provider_key:
            raise ValueError(f"Job provider {provider_key} does not match this worker")

        source = self.artifacts.get_required(UUID(job.input["input_artifact_id"]))
        source_id, project_id = source.id, job.project_id
        if source.project_id != project_id:
            raise ValueError("Job input must belong to the job project")
        accepted_types = {ArtifactType.AUDIO_FILE}
        if capability == JobType.MIDI_TRANSCRIPTION:
            accepted_types.add(ArtifactType.STEM_AUDIO)
        if capability == JobType.BAR_TIMING:
            if not is_generated_midi(source):
                raise ValueError("Bar timing requires a generated midi_file artifact")
        elif source.type not in accepted_types:
            raise ValueError(f"{capability} requires an audio artifact")

        source_duration = (source.artifact_metadata or {}).get("duration_seconds") or 0.0
        source_key = source.storage_path
        # Release the read transaction before running a potentially long inference.
        self.db.rollback()
        try:
            input_path = self.storage.materialize(source_key, work.parent / "input" / Path(source_key).name)
        except FileNotFoundError as exc:
            raise FileNotFoundError(f"Input artifact file not found for id {source_id}") from exc
        initialize_provider_registry()
        provider = ProviderRegistry.get(capability, provider_key)
        if not provider.is_available:
            raise ValueError(f"Provider '{provider_key}' is not available in this environment")

        work.mkdir(parents=True)
        if capability == JobType.STEM_SEPARATION:
            files = handle_stem_separation(provider, input_path, work, params)
        elif capability == JobType.MIDI_TRANSCRIPTION:
            files = handle_midi_transcription(provider, input_path, work, params, source_duration)
        elif capability == JobType.BAR_TIMING:
            files = handle_bar_timing(provider, input_path, work, source_duration)
        else:
            raise ValueError(f"No handler implemented for capability: {capability}")
        return files, source_id, project_id

    def _publish(
        self,
        job_id: UUID,
        attempt_id: UUID,
        scratch: Path,
        files: list[OutputFile],
        source_id: UUID,
        project_id: UUID,
    ) -> dict:
        staged = scratch / "publish"
        staged.mkdir()
        if not files:
            raise ValueError("Provider produced no output files")
        prepared = []
        seen = set()
        work = (scratch / "work").resolve()
        for item in files:
            source = item.path.resolve(strict=True)
            relative_path = source.relative_to(work)
            if not source.is_file() or source in seen:
                raise ValueError("Expected a distinct regular file for each output artifact")
            seen.add(source)
            target = staged / relative_path
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.open("rb") as input_file, target.open("xb") as output_file:
                shutil.copyfileobj(input_file, output_file)
                output_file.flush()
                os.fsync(output_file.fileno())
            prepared.append((item, target))
        for directory, _, _ in os.walk(staged, topdown=False):
            _sync_directory(Path(directory))

        destination = scratch.parent.parent / JOB_RESULTS_DIR / str(attempt_id)
        if not self.claims.fence(
            job_id, attempt_id, status=JobStatus.SUCCEEDED, progress=1.0,
            attempt_id=None, lease_expires_at=None,
        ):
            self.db.rollback()
            return self._current_result(job_id)

        output_ids = []
        transkun_midi_id = None
        for item, path in prepared:
            artifact = self.artifacts.create(
                artifact_type=item.type,
                project_id=project_id,
                storage_path=str((destination / path.relative_to(staged)).relative_to(self.storage.root)),
                producing_job_id=job_id,
                parent_artifact_id=source_id,
                file_size_bytes=path.stat().st_size,
                metadata=item.metadata,
            )
            output_ids.append(str(artifact.id))
            if item.type == ArtifactType.MIDI_FILE and item.metadata.model_provider_key == "transkun_v2":
                transkun_midi_id = artifact.id
        job = self.db.get(Job, job_id, populate_existing=True)
        job.output = {"artifact_ids": output_ids}
        self.db.flush()

        if self.storage.remote:
            self.storage.publish_directory(staged, destination.relative_to(self.storage.root).as_posix())
        else:
            destination.parent.mkdir(exist_ok=True)
            staged.rename(destination)
            _sync_directory(destination.parent)
            _sync_directory(destination.parent.parent)
            _sync_directory(destination.parent.parent.parent)
            _sync_directory(self.storage.root)
        # Keep promoted files if commit raises. The server may already have committed.
        self.db.commit()
        if transkun_midi_id is not None:
            self._queue_bar_timing(project_id, transkun_midi_id)
        return {"status": JobStatus.SUCCEEDED, "output_artifact_ids": output_ids}

    def _queue_bar_timing(self, project_id: UUID, midi_id: UUID) -> None:
        # Only the winning publisher submits a follow-up, after committing the MIDI.
        # An enqueue failure is recorded on the bar job by the submission service.
        try:
            available = worker_available("duet") if isolated_workers() else duet_available()
            if available:
                JobService(self.db).submit_job(project_id, JobType.BAR_TIMING, midi_id, {"provider_key": "duet"})
        except Exception:
            logger.exception("Could not submit DuET follow-up for artifact %s", midi_id)


def _sync_directory(directory: Path) -> None:
    descriptor = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
