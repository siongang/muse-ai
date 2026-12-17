"""Persist job claim identity, lease, and attempt count."""

from alembic import op
import sqlalchemy as sa

from app.models.job import GUID


revision = "20261216_0006"
down_revision = "20261207_0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("jobs")}
    columns = (
        sa.Column("attempt_id", GUID(), nullable=True),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
    )
    for column in columns:
        if column.name not in existing:
            op.add_column("jobs", column)


def downgrade() -> None:
    for column in ("attempt_count", "lease_expires_at", "attempt_id"):
        op.drop_column("jobs", column)
