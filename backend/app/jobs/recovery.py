"""Renew isolated job claims and replace missing broker deliveries from the DB."""
from contextlib import contextmanager
from datetime import timedelta
import logging
from threading import Event, Thread
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import SQLAlchemyError

from app.capabilities.provider_catalog import ProviderDescriptor
from app.capabilities.worker_runtime import isolated_workers, provider_queue, readiness_client
from app.core.constants import JobStatus
from app.db import session
from app.jobs.claims import JobClaims
from app.models.job import Job

logger = logging.getLogger(__name__)
RENEW_SECONDS = 15
SCAN_SECONDS = 10
REDELIVERY_SECONDS = 45


@contextmanager
def renew_while_running(job_id: UUID, token: UUID):
    if not isolated_workers():
        yield
        return

    stop = Event()

    def heartbeat():
        while not stop.wait(RENEW_SECONDS):
            try:
                # The inference thread owns its session and publication transaction.
                with session.SessionLocal.begin() as db:
                    if not JobClaims(db).renew(job_id, token):
                        return
            except SQLAlchemyError:
                logger.exception("Could not renew attempt %s for job %s", token, job_id)

    thread = Thread(target=heartbeat, name="job-lease", daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(timeout=1)


def recover_one(provider: ProviderDescriptor) -> UUID | None:
    """Reserve one stale delivery without holding a database lock across Redis I/O."""
    from app.tasks.job_tasks import process_audio_job

    queue = provider_queue(provider.provider_key)
    # Don't keep adding copies behind a backlog on the dedicated provider queue.
    with readiness_client() as broker:
        if broker.llen(queue):
            return None

    with session.SessionLocal.begin() as db:
        now = db.scalar(select(func.now()))
        last_update = func.coalesce(Job.updated_at, Job.created_at)
        job = db.scalar(
            select(Job)
            .where(
                Job.type == provider.capability,
                Job.params["provider_key"].as_string() == provider.provider_key,
                last_update <= now - timedelta(seconds=REDELIVERY_SECONDS),
                or_(
                    Job.status == JobStatus.QUEUED,
                    and_(
                        Job.status == JobStatus.RUNNING,
                        or_(Job.lease_expires_at.is_(None), Job.lease_expires_at <= func.now()),
                    ),
                ),
            )
            .order_by(last_update, Job.id)
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if job is None:
            return None
        job_id = job.id
        # Rate-limit even if publishing fails or this process exits before send.
        # Only the normal claim path may change attempt count or ownership.
        job.updated_at = now

    process_audio_job.apply_async(args=[str(job_id)], queue=queue, retry=False)
    logger.info("Recovered delivery for job %s on %s", job_id, queue)
    return job_id


def recovery_loop(stop: Event, provider: ProviderDescriptor) -> None:
    while not stop.is_set():
        try:
            recover_one(provider)
        except Exception:
            # A lost DB connection or broker outage must not terminate the scanner.
            logger.exception("Job recovery failed for %s", provider.provider_key)
        stop.wait(SCAN_SECONDS)
