"""Add artifact indexes to databases previously provisioned by ORM startup."""

from alembic import op
import sqlalchemy as sa


revision = "20261207_0005"
down_revision = "20260325_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    existing = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("artifacts")}
    for column in ("project_id", "parent_artifact_id", "type"):
        name = f"ix_artifacts_{column}"
        if name not in existing:
            op.create_index(name, "artifacts", [column])


def downgrade() -> None:
    # Revision 0001 already defines these indexes.
    pass
