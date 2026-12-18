"""Run one CPU provider queue with expiring worker-reported readiness."""
import logging
import os
from threading import Event, Thread

from celery.signals import worker_ready, worker_shutdown
from redis.exceptions import RedisError

from app.capabilities.provider_catalog import PROVIDERS
from app.capabilities.worker_runtime import HEARTBEAT_INTERVAL, WorkerReadiness, provider_queue, readiness_owner_file
from app.celery_app import celery_app
from app.jobs.recovery import recovery_loop
from app.providers.registry import ProviderRegistry, initialize_provider_registry

logger = logging.getLogger(__name__)


def main() -> None:
    if os.environ.get("MUSICAI_ISOLATED_WORKERS") != "1":
        raise SystemExit("Set MUSICAI_ISOLATED_WORKERS=1 for the isolated worker")
    key = os.environ["MUSICAI_WORKER_PROVIDER"]
    descriptor = next((item for item in PROVIDERS.values() if item.provider_key == key), None)
    if descriptor is None:
        raise SystemExit(f"Unknown worker provider: {key}")
    owner_file = readiness_owner_file(key)
    owner_file.unlink(missing_ok=True)
    initialize_provider_registry()
    provider = ProviderRegistry.get(descriptor.capability, key)
    provider.validate_runtime()
    stop = Event()
    readiness = WorkerReadiness(key)
    owner_file.write_text(readiness.owner)

    def heartbeat() -> None:
        while not stop.is_set():
            try:
                readiness.refresh()
            except RedisError:
                logger.warning("Unable to publish worker readiness for %s", key)
            stop.wait(HEARTBEAT_INTERVAL)

    thread = Thread(target=heartbeat, daemon=True)
    # A slow broker or database scan must not prevent readiness refreshes.
    recovery = Thread(target=recovery_loop, args=(stop, descriptor), daemon=True)

    def ready(**kwargs) -> None:
        thread.start()
        recovery.start()

    def shutdown(**kwargs) -> None:
        stop.set()
        if recovery.is_alive():
            recovery.join(timeout=2)
        if thread.is_alive():
            thread.join(timeout=5)
        try:
            readiness.close()
        except RedisError:
            logger.warning("Unable to revoke worker readiness for %s; the lease will expire", key)
        owner_file.unlink(missing_ok=True)
        # The lease also expires automatically after an abrupt worker exit.

    worker_ready.connect(ready, weak=False)
    worker_shutdown.connect(shutdown, weak=False)
    celery_app.worker_main([
        "worker", "--loglevel=info", "--pool=solo", "--concurrency=1",
        "--queues", provider_queue(key), "--hostname", f"{key}@%h",
    ])


if __name__ == "__main__":
    main()
