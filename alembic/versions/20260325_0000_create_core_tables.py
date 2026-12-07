"""Create the core schema that predates the artifact revisions."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20260325_0000"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    existing = set(sa.inspect(bind).get_table_names())
    guid = sa.String(36).with_variant(postgresql.UUID(as_uuid=True), "postgresql")
    timestamp = sa.DateTime(timezone=True)

    # Existing developer databases may already have these tables from ORM startup.
    if "projects" not in existing:
        op.create_table(
            "projects",
            sa.Column("id", guid, primary_key=True),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("tempo", sa.Float(), nullable=False),
            sa.Column("key", sa.String(16), nullable=False),
            sa.Column("time_signature", sa.JSON(), nullable=False),
            sa.Column("description", sa.Text()),
            sa.Column("thumbnail", sa.String(512)),
            sa.Column("tree_snapshot", sa.JSON()),
            sa.Column("created_at", timestamp, server_default=sa.func.now()),
            sa.Column("updated_at", timestamp, server_default=sa.func.now()),
        )

    if "jobs" not in existing:
        op.create_table(
            "jobs",
            sa.Column("id", guid, primary_key=True),
            sa.Column("project_id", guid, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
            sa.Column("type", sa.String(), nullable=False),
            sa.Column("status", sa.String(), nullable=False),
            sa.Column("input", sa.JSON(), nullable=False),
            sa.Column("params", sa.JSON()),
            sa.Column("output", sa.JSON()),
            sa.Column("progress", sa.Float()),
            sa.Column("error_message", sa.Text()),
            sa.Column("created_at", timestamp, server_default=sa.func.now()),
            sa.Column("updated_at", timestamp, server_default=sa.func.now()),
        )

    if "sessions" not in existing:
        op.create_table(
            "sessions",
            sa.Column("id", guid, primary_key=True),
            sa.Column("user_id", guid),
            sa.Column("session_metadata", sa.JSON()),
            sa.Column("created_at", timestamp, server_default=sa.func.now()),
            sa.Column("last_activity_at", timestamp, server_default=sa.func.now()),
        )

    if "agent_steps" not in existing:
        op.create_table(
            "agent_steps",
            sa.Column("id", guid, primary_key=True),
            sa.Column("session_id", guid, sa.ForeignKey("sessions.id"), nullable=False),
            sa.Column("step_number", sa.Integer(), nullable=False),
            sa.Column("step_type", sa.String(), nullable=False),
            sa.Column("content", sa.JSON(), nullable=False),
            sa.Column("created_at", timestamp, server_default=sa.func.now()),
        )
        op.create_index("ix_agent_steps_session_id", "agent_steps", ["session_id"])

    if "audio_sessions" not in existing:
        op.create_table(
            "audio_sessions",
            sa.Column("id", guid, primary_key=True),
            sa.Column("project_id", guid, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("tracks", sa.JSON(), nullable=False),
            sa.Column("master_gain", sa.Float(), nullable=False),
            sa.Column("created_at", timestamp, server_default=sa.func.now()),
            sa.Column("updated_at", timestamp, server_default=sa.func.now()),
        )


def downgrade() -> None:
    raise RuntimeError("The baseline may include pre-existing tables. Restore a backup to roll it back.")
