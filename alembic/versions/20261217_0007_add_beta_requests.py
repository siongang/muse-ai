"""Store private beta interest separately from projects and access."""

from alembic import op
import sqlalchemy as sa


revision = "20261217_0007"
down_revision = "20261216_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "beta_requests",
        sa.Column("email", sa.String(254), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("beta_requests")
