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

From `backend/`, with the virtual environment active, start the API:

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

Use [Swagger UI](http://localhost:8000/api/docs) for live routes and schemas, or the [processing workflows](../docs/WORKFLOWS.md) for the sequence of calls. The [health endpoint](http://localhost:8000/api/health) checks that the API responds.

From the repository root, run the existing test suite with `backend/venv/bin/python -m pytest -q`.
