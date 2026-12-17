"""Celery task delivery and retry for capability-backed jobs."""
from uuid import UUID

from celery.exceptions import Reject
from sqlalchemy.exc import OperationalError

from app.celery_app import celery_app
from app.core.constants import JobStatus
from app.db.session import SessionLocal


@celery_app.task(
    bind=True, name="process_audio_job", max_retries=None, acks_on_failure_or_timeout=False,
)
def process_audio_job(self, job_id: str) -> dict:
    from app.jobs.dispatcher import JobDispatcher

    try:
        job_uuid = UUID(job_id)
    except ValueError:
        return {"status": JobStatus.FAILED, "error": f"Invalid job_id format: {job_id}"}

    try:
        with SessionLocal() as db:
            result = JobDispatcher(db).dispatch(job_uuid)
    except OperationalError:
        # The database may be temporarily unavailable before we can record a transition.
        result = {"status": JobStatus.QUEUED}

    if result["status"] in {JobStatus.QUEUED, JobStatus.RUNNING}:
        # Redelivery after a worker kill can arrive before the old lease expires.
        # Broker delivery retries are independent of the persisted inference attempt limit.
        try:
            raise self.retry(countdown=60 if result["status"] == JobStatus.RUNNING else 5)
        except Reject as exc:
            raise Reject(exc.reason, requeue=True) from exc
    return result
