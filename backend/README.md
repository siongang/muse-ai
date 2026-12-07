# Backend

FastAPI validates project requests, Celery runs processing jobs, and the database records source and output artifacts. See the [architecture](../docs/ARCHITECTURE.md) for layer boundaries.

## Run locally

You need a Python version supported by the model runtime, FFmpeg on your PATH, and a running Redis instance. The [requirements file](requirements.txt) describes the PyTorch and Demucs setup for the full backend.

From `backend/`:

```bash
python3 -m venv venv
source venv/bin/activate
# Follow the runtime notes in requirements.txt before installing the full stack.
pip install -r requirements.txt
cp -n .env.example .env
```

Set `DATABASE_URL` in `.env` to your database. For local SQLite use `sqlite:///./test.db`. Use the same database, storage root, and Redis configuration for the API and worker. Keep the worker in the same directory for relative database and storage paths.

From `backend/`, with the virtual environment active, migrate the database before starting the API or worker:

```bash
alembic -c ../alembic.ini upgrade head
alembic -c ../alembic.ini current
```

`DATABASE_URL` in the shell takes precedence over `backend/.env`. Keep relative SQLite paths relative to `backend/` for all three processes, or use an absolute SQLite URL. Run the same migration command once per deployment before starting the updated API and workers.

For an existing database, back up its database and media files and test the upgrade on a copy first. Alembic can adopt the artifact-first schema previously created on API startup, and databases already on a recorded revision can upgrade directly. If the retired `audio` table still holds rows, the upgrade stops and preserves them. Recover those recordings into the artifact-first schema on the copy and verify their files and references before retiring the legacy table. Restore the backup if you need to roll back a failed deployment.

Start the API:

```bash
uvicorn app.main:app --reload
```

Start the worker in a second terminal. Source the local environment file if these variables are not already exported. For local development, the `solo` pool runs one job at a time.

```bash
set -a
source .env
set +a
celery -A app.celery_app worker --loglevel=info --pool=solo
```

`STORAGE_ROOT` defaults to `backend/tmp`. Set `OPENAI_API_KEY` for chat features.

## API and tests

Use [Swagger UI](http://localhost:8000/api/docs) for live routes and schemas, or the [processing workflows](../docs/API.md) for the sequence of calls. The [health endpoint](http://localhost:8000/api/health) checks that the API responds.

From the repository root, run `backend/venv/bin/python -m pytest -q`. The fast-test dependencies are in `backend/requirements-test.txt`. To run the same migration checks on PostgreSQL, set `MUSICAI_TEST_POSTGRES_URL` to a test database whose role can create and drop disposable schemas.
