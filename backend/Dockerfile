FROM node:22-bookworm-slim AS youtube-node

FROM python:3.11-slim-bookworm AS backend-runtime
ARG TARGETARCH
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/app/backend \
    STORAGE_ROOT=/media MUSICAI_ISOLATED_WORKERS=1 MUSICAI_MAX_UPLOAD_MIB=50 \
    MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10001 musicai && useradd -m -u 10001 -g 10001 musicai \
    && mkdir -p /media /app && chown musicai:musicai /media /app
WORKDIR /app
COPY backend/requirements-api-linux-${TARGETARCH}.lock /app/backend/requirements-api-linux.lock
RUN pip install --no-cache-dir -r backend/requirements-api-linux.lock && pip check
COPY backend/app /app/backend/app
COPY alembic.ini /app/
COPY alembic /app/alembic
USER musicai
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

# YouTube import is opt-in at runtime and needs an API-only downloader and JS engine.
FROM backend-runtime AS api
ARG TARGETARCH
USER root
COPY --from=youtube-node /usr/local/bin/node /usr/local/bin/node
COPY backend/requirements-youtube-linux-${TARGETARCH}.lock /app/backend/requirements-youtube-linux.lock
RUN pip install --no-cache-dir -r backend/requirements-youtube-linux.lock && pip check
USER musicai

FROM backend-runtime AS worker
ARG TARGETARCH
USER root
COPY backend/requirements-transkun-linux-${TARGETARCH}.lock /app/backend/requirements-transkun-linux.lock
# ncls may require a source build on arm64. Keep the toolchain out of runtime.
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r backend/requirements-transkun-linux.lock && pip check \
    && apt-get purge -y --auto-remove build-essential && rm -rf /var/lib/apt/lists/*
USER musicai
ENV MUSICAI_WORKER_PROVIDER=transkun_v2
HEALTHCHECK --interval=15s --timeout=5s --start-period=120s CMD ["python", "-c", "import os; from app.capabilities.worker_runtime import worker_instance_available; raise SystemExit(0 if worker_instance_available(os.environ['MUSICAI_WORKER_PROVIDER']) else 1)"]
CMD ["python", "-m", "app.worker"]

FROM backend-runtime AS worker-demucs
ARG TARGETARCH
USER root
RUN test "$TARGETARCH" = amd64
COPY backend/requirements-demucs-linux-amd64.lock /app/backend/
RUN apt-get update && apt-get install -y --no-install-recommends git build-essential \
    && pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r backend/requirements-demucs-linux-amd64.lock && pip check \
    && apt-get purge -y --auto-remove git build-essential && rm -rf /var/lib/apt/lists/*
USER musicai
ENV MUSICAI_WORKER_PROVIDER=demucs_htdemucs
HEALTHCHECK --interval=15s --timeout=5s --start-period=120s CMD ["python", "-c", "import os; from app.capabilities.worker_runtime import worker_instance_available; raise SystemExit(0 if worker_instance_available(os.environ['MUSICAI_WORKER_PROVIDER']) else 1)"]
CMD ["python", "-m", "app.worker"]

FROM backend-runtime AS worker-basic-pitch
ARG TARGETARCH
USER root
RUN test "$TARGETARCH" = amd64
COPY backend/requirements-basic-pitch-linux-amd64.lock /app/backend/
RUN pip install --no-cache-dir -r backend/requirements-basic-pitch-linux-amd64.lock && pip check
USER musicai
ENV MUSICAI_WORKER_PROVIDER=basic_pitch_v2 CUDA_VISIBLE_DEVICES=-1
HEALTHCHECK --interval=15s --timeout=5s --start-period=120s CMD ["python", "-c", "import os; from app.capabilities.worker_runtime import worker_instance_available; raise SystemExit(0 if worker_instance_available(os.environ['MUSICAI_WORKER_PROVIDER']) else 1)"]
CMD ["python", "-m", "app.worker"]
