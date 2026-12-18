#!/usr/bin/env bash
# Build and exercise a disposable, protected Linux Compose stack.
set -euo pipefail

scratch=$(mktemp -d)
export MUSICAI_PLATFORM="${MUSICAI_PLATFORM:-linux/amd64}"
if [[ "${MUSICAI_TEST_ALL_MODELS:-0}" == 1 ]]; then
    export COMPOSE_PROFILES=all-models
else
    export COMPOSE_PROFILES=""
fi
export COMPOSE_PROJECT_NAME="musicai-ci-$(basename "$scratch" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
export MUSICAI_BACKEND_ENV="$scratch/backend.env"
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
tester_password="$(openssl rand -hex 24)"
export MUSICAI_TESTER_HASH="$(docker run --rm caddy:2.10-alpine caddy hash-password --plaintext "$tester_password")"
export MINIO_ROOT_USER="musicai-ci"
export MINIO_ROOT_PASSWORD="$(openssl rand -hex 24)"
local_project="$COMPOSE_PROJECT_NAME"
object_project="$COMPOSE_PROJECT_NAME-s3"
restore_project="$COMPOSE_PROJECT_NAME-restore"
demo_container="$COMPOSE_PROJECT_NAME-demo"
compose_files=(-f compose.yaml)

cleanup() {
    status=$?
    if [ "$status" -ne 0 ]; then
        docker compose "${compose_files[@]}" ps --all || true
        docker compose "${compose_files[@]}" logs --tail 100 || true
    fi
    docker rm -f "$demo_container" >/dev/null 2>&1 || true
    docker compose -p "$local_project" down --volumes --remove-orphans || true
    docker compose -p "$restore_project" down --volumes --remove-orphans || true
    docker compose -p "$object_project" -f compose.yaml -f compose.s3.yaml down --volumes --remove-orphans || true
    rm -rf "$scratch"
    exit "$status"
}
trap cleanup EXIT

umask 077
cat > "$MUSICAI_BACKEND_ENV" <<ENV
DATABASE_URL=postgresql+psycopg2://musicai:$POSTGRES_PASSWORD@postgres:5432/musicai
REDIS_HOST=redis
MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2
MUSICAI_STORAGE_BACKEND=local
MUSICAI_MAX_UPLOAD_MIB=50
ENV

docker compose config --quiet
docker compose build
docker image inspect -f '{{.Os}}/{{.Architecture}}' musicai-web:local musicai-api:local musicai-worker:local | tee "$scratch/platforms"
test "$(grep -Fxc "$MUSICAI_PLATFORM" "$scratch/platforms")" = 3
docker run --rm musicai-api:local python -c 'import importlib.util as u; assert all(u.find_spec(name) is None for name in ("torch", "torchaudio", "transkun", "demucs", "basic_pitch")); assert u.find_spec("yt_dlp") and u.find_spec("yt_dlp_ejs")'
docker run --rm musicai-api:local node --version
docker run --rm musicai-api:local python -m yt_dlp --version
# The repository's existing piano study demo supplies a short real piano fixture.
docker create --name "$demo_container" --entrypoint ffmpeg \
    -v "$PWD/frontend/public/study/ballade-68-99.mp4:/demo.mp4:ro" \
    musicai-api:local -hide_banner -loglevel error -ss 5 -i /demo.mp4 \
    -t 5 -vn -ac 1 -ar 22050 -c:a pcm_s16le /tmp/demo.wav >/dev/null
docker start -a "$demo_container"
docker cp "$demo_container:/tmp/demo.wav" "$scratch/demo.wav"
docker rm "$demo_container" >/dev/null
docker compose up --detach --wait --wait-timeout "${MUSICAI_COMPOSE_WAIT_TIMEOUT:-600}" --no-build

gateway=http://127.0.0.1:18080
test "$(curl -s -o /dev/null -w '%{http_code}' "$gateway/api/health")" = 401
for path in / /study /instruments/ms-basic-grand-v1.flac /study/ballade-68-99.mp4; do
    curl --fail --silent --show-error -u "tester:$tester_password" "$gateway$path" -o "$scratch/web-response"
    test -s "$scratch/web-response"
    if [[ "$path" == /instruments/* || "$path" == /study/* ]]; then
        cmp "frontend/public$path" "$scratch/web-response"
    fi
done
curl --fail --silent --show-error -u "tester:$tester_password" "$gateway/api/health"

if [[ "${MUSICAI_TEST_ALL_MODELS:-0}" == 1 ]]; then
    if [[ "$MUSICAI_PLATFORM" == linux/amd64 ]]; then
        python deploy/compose/smoke_workers.py --password "$tester_password" --source "$scratch/demo.wav" --parallel
    else
        python deploy/compose/smoke_workers.py --password "$tester_password" --source "$scratch/demo.wav"
    fi
    for service in worker worker-demucs worker-basic-pitch; do
        echo "$service:"
        docker compose exec -T "$service" python -c 'from pathlib import Path; p=Path("/sys/fs/cgroup/memory.peak"); print("Worker cgroup peak bytes:", p.read_text().strip() if p.is_file() else "unavailable")'
    done

    docker compose down --volumes
    export COMPOSE_PROJECT_NAME="$object_project"
    compose_files=(-f compose.yaml -f compose.s3.yaml)
    docker compose "${compose_files[@]}" config --quiet
    docker compose "${compose_files[@]}" up --detach --wait --wait-timeout 600 --no-build
    for service in api worker worker-demucs worker-basic-pitch; do
        container=$(docker compose "${compose_files[@]}" ps -q "$service")
        test "$(docker inspect --format '{{len .Mounts}}' "$container")" = 0
    done
    export COMPOSE_FILE=compose.yaml:compose.s3.yaml
    if [[ "$MUSICAI_PLATFORM" == linux/amd64 ]]; then
        python deploy/compose/smoke_workers.py --password "$tester_password" --source "$scratch/demo.wav" --parallel
    else
        python deploy/compose/smoke_workers.py --password "$tester_password" --source "$scratch/demo.wav"
    fi
    unset COMPOSE_FILE
    exit 0
fi

python deploy/compose/smoke.py --password "$tester_password" --source "$scratch/demo.wav" --require-notes | tee "$scratch/local-report.json"
docker compose exec -T worker python -c 'from pathlib import Path; p=Path("/sys/fs/cgroup/memory.peak"); print("Worker cgroup peak bytes:", p.read_text().strip() if p.is_file() else "unavailable")'
python deploy/compose/queue_recovery.py "$scratch/local-report.json" --project "$local_project" --password "$tester_password"
python deploy/compose/job_recovery.py "$scratch/local-report.json" --project "$local_project" --password "$tester_password"

# Recreate the application containers while retaining all durable data volumes.
docker compose up --detach --wait --wait-timeout 300 --no-build --force-recreate
python deploy/compose/verify_media.py "$scratch/local-report.json" --password "$tester_password"

# Quiescent copy of the database and volume, then restore to distinct volumes.
docker compose stop gateway api web worker
docker compose exec -T postgres pg_dump -U musicai -d musicai -Fc > "$scratch/database.dump"
docker compose run --rm --no-deps -T --entrypoint tar api -C /media -cf - . > "$scratch/media.tar"
export COMPOSE_PROJECT_NAME="$restore_project"
docker compose up -d --wait postgres redis
docker compose exec -T postgres pg_restore -U musicai -d musicai --exit-on-error < "$scratch/database.dump"
docker compose run --rm --no-deps -T --entrypoint tar api -C /media -xf - < "$scratch/media.tar"
docker compose up --detach --wait --wait-timeout 300 --no-build
python deploy/compose/verify_media.py "$scratch/local-report.json" --password "$tester_password"
docker compose down --volumes

# Test the same image bytes against independent object storage and an empty DB.
# A different project keeps the persistent volume and MinIO setups isolated.
docker compose -p "$local_project" down --volumes
export COMPOSE_PROJECT_NAME="$object_project"
compose_files=(-f compose.yaml -f compose.s3.yaml)
docker compose "${compose_files[@]}" config --quiet
docker compose "${compose_files[@]}" up --detach --wait --wait-timeout 300 --no-build
python deploy/compose/smoke.py --password "$tester_password" --source "$scratch/demo.wav" --require-notes
