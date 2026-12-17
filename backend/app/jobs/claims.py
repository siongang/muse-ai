"""Atomic claims and fenced job state transitions for worker attempts."""
from datetime import timedelta
from uuid import UUID, uuid4

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session

from app.celery_app import celery_app
from app.core.constants import JobStatus
from app.models.job import Job

MAX_ATTEMPTS = 4


class JobClaims:
    def __init__(self, db: Session):
        self.db = db

    def claim(self, job_id: UUID) -> UUID | None:
        attempt_id = uuid4()
        # Use the database clock, with a margin after Celery kills an over-limit worker.
        deadline = self.db.scalar(select(func.now())) + timedelta(
            seconds=celery_app.conf.task_time_limit + 120,
        )
        eligible = or_(
            Job.status == JobStatus.QUEUED,
            and_(
                Job.status == JobStatus.RUNNING,
                or_(Job.lease_expires_at.is_(None), Job.lease_expires_at <= func.now()),
            ),
        )
        claimed = self.db.execute(
            update(Job)
            .where(Job.id == job_id, eligible, Job.attempt_count < MAX_ATTEMPTS)
            .values(
                status=JobStatus.RUNNING, attempt_id=attempt_id, lease_expires_at=deadline,
                attempt_count=Job.attempt_count + 1, progress=0.0, error_message=None,
            )
            .execution_options(synchronize_session=False)
        ).rowcount == 1
        if not claimed:
            self.db.execute(
                update(Job)
                .where(Job.id == job_id, eligible, Job.attempt_count >= MAX_ATTEMPTS)
                .values(
                    status=JobStatus.FAILED, attempt_id=None, lease_expires_at=None,
                    error_message="Processing stopped after the maximum number of attempts.",
                )
                .execution_options(synchronize_session=False)
            )
        self.db.commit()
        return attempt_id if claimed else None

    def fence(self, job_id: UUID, token: UUID, **values) -> bool:
        """Compare and set while holding the row lock until commit or rollback."""
        return self.db.execute(
            update(Job)
            .where(
                Job.id == job_id,
                Job.status == JobStatus.RUNNING,
                Job.attempt_id == token,
                Job.lease_expires_at > func.now(),
            )
            .values(**values)
            .execution_options(synchronize_session=False)
        ).rowcount == 1
