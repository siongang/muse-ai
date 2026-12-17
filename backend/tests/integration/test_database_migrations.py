"""Exercise the supported Alembic paths with disposable databases."""

import os
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
import pytest
import sqlalchemy as sa
from sqlalchemy.orm import Session as DbSession

from app.db.base import Base
from app.models import AgentStep, Artifact, AudioSession, BetaRequest, Job, Project, Session
from app.services.beta_requests import record_beta_request


CONFIG_PATH = Path(__file__).resolve().parents[3] / "alembic.ini"
ARTIFACT_INDEXES = {
    "ix_artifacts_parent_artifact_id",
    "ix_artifacts_project_id",
    "ix_artifacts_type",
}


@pytest.fixture(params=["sqlite", "postgresql"])
def database(request, tmp_path, monkeypatch):
    admin = None
    if request.param == "sqlite":
        url = sa.URL.create("sqlite", database=str(tmp_path / "migrations.db"))
    else:
        postgres_url = os.getenv("MUSICAI_TEST_POSTGRES_URL")
        if not postgres_url:
            pytest.skip("Set MUSICAI_TEST_POSTGRES_URL to test a disposable PostgreSQL schema")
        admin = sa.create_engine(postgres_url)
        schema = f"musicai_migration_{uuid4().hex}"
        with admin.begin() as connection:
            connection.execute(sa.schema.CreateSchema(schema))
        url = admin.url.update_query_dict({"options": f"-csearch_path={schema}"})

    monkeypatch.setenv("DATABASE_URL", url.render_as_string(hide_password=False))
    engine = sa.create_engine(url)
    try:
        yield engine, Config(str(CONFIG_PATH))
    finally:
        engine.dispose()
        if admin is not None:
            with admin.begin() as connection:
                connection.execute(sa.schema.DropSchema(schema, cascade=True))
            admin.dispose()


def test_fresh_database_reaches_head(database):
    engine, config = database

    command.upgrade(config, "head")
    command.upgrade(config, "head")
    command.check(config)

    with engine.connect() as connection:
        assert MigrationContext.configure(connection).get_current_revision() == (
            ScriptDirectory.from_config(config).get_current_head()
        )
    assert set(sa.inspect(engine).get_table_names()) == {*Base.metadata.tables, "alembic_version"}


@pytest.mark.parametrize("previous_revision", [None, "20260325_0004"])
def test_existing_database_keeps_projects_jobs_sessions_and_artifacts(database, previous_revision):
    engine, config = database
    legacy_tables = [table for table in Base.metadata.sorted_tables if table is not BetaRequest.__table__]
    Base.metadata.create_all(engine, tables=legacy_tables)
    # ORM startup before this change did not create the artifact indexes.
    with engine.begin() as connection:
        for index in Artifact.__table__.indexes:
            index.drop(connection)
    if previous_revision:
        command.stamp(config, previous_revision)

    with DbSession(engine, expire_on_commit=False) as session:
        project = Project(name="Practice")
        conversation = Session(session_metadata={"title": "Piano"})
        session.add_all([project, conversation])
        session.flush()
        source = Artifact(type="audio_file", project_id=project.id, storage_path="source.wav")
        step = AgentStep(
            session_id=conversation.id, step_number=1, step_type="message", content={"text": "Play it"}
        )
        mix = AudioSession(project_id=project.id, name="Backing mix", tracks=[{"gain": 0.75}])
        session.add_all([source, step, mix])
        session.flush()
        job = Job(
            project_id=project.id, type="midi_transcription", status="succeeded",
            input={"input_artifact_id": str(source.id)},
        )
        session.add(job)
        session.flush()
        result = Artifact(
            type="note_events", project_id=project.id, producing_job_id=job.id,
            parent_artifact_id=source.id, storage_path="notes.json", artifact_metadata={"version": 1},
        )
        session.add(result)
        session.flush()
        job.output = {"artifact_ids": [str(result.id)]}
        session.commit()

    command.upgrade(config, "head")
    command.upgrade(config, "head")
    command.check(config)

    with DbSession(engine) as session:
        assert session.get(Project, project.id).name == project.name
        assert session.get(Artifact, source.id).storage_path == source.storage_path
        assert session.get(Job, job.id).output == job.output
        assert session.get(AudioSession, mix.id).tracks == mix.tracks
        assert session.get(AgentStep, step.id).content == step.content
        assert session.get(Session, conversation.id).session_metadata == conversation.session_metadata
        saved_result = session.get(Artifact, result.id)
        assert saved_result.parent_artifact_id == source.id
        assert saved_result.producing_job_id == job.id
        assert saved_result.artifact_metadata == result.artifact_metadata

    assert {index["name"] for index in sa.inspect(engine).get_indexes("artifacts")} == ARTIFACT_INDEXES


@pytest.mark.parametrize("previous_revision", [None, "20260325_0003"])
def test_upgrade_preserves_legacy_recordings_when_it_stops(database, previous_revision):
    engine, config = database
    if previous_revision:
        command.upgrade(config, previous_revision)

    legacy_audio = sa.Table(
        "audio", sa.MetaData(),
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("file_path", sa.String),
    )
    with engine.begin() as connection:
        legacy_audio.create(connection)
        connection.execute(legacy_audio.insert().values(id=1, file_path="legacy.wav"))

    with pytest.raises(RuntimeError, match="legacy audio table contains recordings"):
        command.upgrade(config, "head")

    with engine.connect() as connection:
        assert connection.scalar(sa.select(legacy_audio.c.file_path)) == "legacy.wav"
        assert MigrationContext.configure(connection).get_current_revision() == previous_revision
    if previous_revision is None:
        assert sa.inspect(engine).get_table_names() == ["audio"]


def test_attempt_migration_upgrades_real_previous_schema(database):
    engine, config = database
    command.upgrade(config, "20261207_0005")
    metadata = sa.MetaData()
    jobs = sa.Table("jobs", metadata, autoload_with=engine)
    assert "attempt_id" not in jobs.c
    project_id, running_id, succeeded_id, result_id = (uuid4() for _ in range(4))
    with DbSession(engine) as session:
        session.add(Project(id=project_id, name="Existing recordings"))
        session.commit()
    if engine.dialect.name == "sqlite":
        project_id, running_id, succeeded_id = map(str, (project_id, running_id, succeeded_id))

    with engine.begin() as connection:
        connection.execute(jobs.insert(), [
            {"id": running_id, "project_id": project_id, "type": "midi_transcription",
             "status": "running", "input": {}, "output": None},
            {"id": succeeded_id, "project_id": project_id, "type": "midi_transcription",
             "status": "succeeded", "input": {}, "output": {"artifact_ids": [str(result_id)]}},
        ])

    command.upgrade(config, "head")
    command.check(config)

    with DbSession(engine) as session:
        interrupted = session.get(Job, UUID(str(running_id)))
        assert interrupted.status == "running"
        assert interrupted.attempt_id is None
        assert interrupted.lease_expires_at is None
        assert interrupted.attempt_count == 0
        assert session.get(Job, UUID(str(succeeded_id))).output == {"artifact_ids": [str(result_id)]}


def test_beta_requests_migrate_and_preserve_first_submission(database):
    engine, config = database
    command.upgrade(config, "20261216_0006")
    assert "beta_requests" not in sa.inspect(engine).get_table_names()
    command.upgrade(config, "head")

    email = "tester@example.com"
    with DbSession(engine) as session:
        record_beta_request(session, email)
        created_at = session.get(BetaRequest, email).created_at
    with DbSession(engine) as session:
        record_beta_request(session, email)
        request = session.scalars(sa.select(BetaRequest)).one()
        assert request.email == email
        assert request.created_at == created_at
