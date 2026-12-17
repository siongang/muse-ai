#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

fail() { printf 'Preflight: %s\n' "$1" >&2; exit 1; }
check() {
    local message=$1
    shift
    "$@" >/dev/null 2>&1 || fail "$message"
}

case ${1:-config} in
    config|ready) ;;
    *) fail 'Usage: preflight.sh [config|ready]' ;;
esac

caddy_bin=${CADDY_BIN:-caddy}
for tool in "$caddy_bin" curl node npm python ffmpeg ffprobe; do
    command -v "$tool" >/dev/null || fail "Install $tool or put it on PATH."
done
check 'Use Node.js 22.' node -e 'process.exit(process.versions.node.split(".")[0] !== "22" ? 1 : 0)'
check 'Activate the Python 3.11 piano environment.' python -c 'import sys; sys.exit(sys.version_info[:2] != (3, 11))'
check 'Resolve dependency conflicts in the piano environment (python -m pip check).' python -m pip check
if [[ ${MUSICAI_YOUTUBE_IMPORT:-} == 1 ]]; then
    check 'Install backend/requirements-youtube.txt in the API Python environment.' \
        python -I -c 'from importlib.util import find_spec; import sys; sys.exit(any(find_spec(name) is None for name in ("yt_dlp", "yt_dlp_ejs")))'
fi

[[ ${DATABASE_URL:-} == postgresql://* || ${DATABASE_URL:-} == postgresql+psycopg2://* ]] || fail 'Export DATABASE_URL for the staging PostgreSQL database.'
[[ ${STORAGE_ROOT:-} == /* && -d $STORAGE_ROOT ]] || fail 'Create and export an absolute, durable STORAGE_ROOT.'
media_probe=$(mktemp "$STORAGE_ROOT/.private-preflight.XXXXXX") || fail 'Grant write access to STORAGE_ROOT.'
rm -f -- "$media_probe"
[[ ${REDIS_HOST:-} == 127.0.0.1 ]] || fail 'Set REDIS_HOST=127.0.0.1 for the dedicated Redis instance.'
[[ -n ${REDIS_PORT:-} && -n ${REDIS_DB:-} && -n ${REDIS_PASSWORD:-} ]] ||
    fail 'Export REDIS_PORT, REDIS_DB and REDIS_PASSWORD for dedicated Redis.'
[[ ${MUSICAI_MIDI_TRANSCRIPTION_PROVIDER:-} == transkun_v2 ]] || fail 'Export MUSICAI_MIDI_TRANSCRIPTION_PROVIDER=transkun_v2.'
[[ ${MUSICAI_MAX_UPLOAD_MIB:-} == 50 ]] || fail 'Export MUSICAI_MAX_UPLOAD_MIB=50 and use an API build that supports it.'
[[ ${NEXT_PUBLIC_API_BASE_URL:-} == /api ]] || fail 'Export NEXT_PUBLIC_API_BASE_URL=/api before building Next.'
[[ ${MUSICAI_TESTER_HASH:-} =~ ^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$ ]] ||
    fail 'Export a bcrypt hash from caddy hash-password as MUSICAI_TESTER_HASH.'
check 'Validate Caddy config and port settings.' "$caddy_bin" validate --config deploy/private/Caddyfile

if [[ ${1:-config} == ready ]]; then
    api_port=${MUSICAI_API_PORT:-18000}
    entry_port=${MUSICAI_PRIVATE_PORT:-18080}
    check 'Start the approved Next build and verify that it serves /study.' \
        curl -fsS --max-time 10 "http://127.0.0.1:${MUSICAI_WEB_PORT:-13000}/study"
    check 'Start the API on its loopback port and check its startup logs.' \
        curl -fsS --max-time 5 "http://127.0.0.1:$api_port/api/health"
    check 'Start a compatible worker on the configured broker and check its startup logs.' \
        env PYTHONPATH=backend python -m celery -A app.celery_app inspect --timeout=5 ping

    check 'Check PostgreSQL connectivity and migrate the staging database to all Alembic heads.' \
        env PYTHONPATH=backend python -c '
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine
import os
with create_engine(os.environ["DATABASE_URL"]).connect() as connection:
    current = set(MigrationContext.configure(connection).get_current_heads())
    expected = set(ScriptDirectory.from_config(Config("alembic.ini")).get_heads())
    if current != expected:
        raise SystemExit(1)
'
    curl -fsS --max-time 5 "http://127.0.0.1:$api_port/api/capabilities/midi_transcription/providers" |
        python -c 'import json, sys; sys.exit(not any(p["provider_key"] == "transkun_v2" and p["is_default"] and p["is_available"] for p in json.load(sys.stdin)))' ||
        fail 'Check API model availability and its default provider.'
    for route in / /study /api /api/health /api/audio/files/test.wav; do
        status=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$entry_port$route") ||
            fail 'Start Caddy on the loopback entry port.'
        [[ $status == 401 ]] || fail "Anonymous request for $route returned $status (expected 401)."
    done
fi
printf 'Private staging %s preflight passed.\n' "${1:-config}"
