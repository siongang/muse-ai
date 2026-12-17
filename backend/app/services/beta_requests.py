from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models.beta_request import BetaRequest


def record_beta_request(db: Session, email: str) -> None:
    """Persist the first submission, even if duplicate requests arrive concurrently."""
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgresql_insert
    db.execute(insert(BetaRequest).values(email=email).on_conflict_do_nothing(index_elements=["email"]))
    db.commit()
