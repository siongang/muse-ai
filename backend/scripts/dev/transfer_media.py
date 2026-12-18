"""Copy registered media between filesystem and S3, with byte-for-byte verification.

Run while the API and workers are stopped, against the matching database and
media snapshot. The database is read only; source files are never deleted.
"""
import argparse
import hashlib
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.artifact import Artifact
from app.storage.durable import S3Storage, media_key
from app.storage.local_storage import LocalStorage


def registered_keys(db: Session) -> list[str]:
    keys = set()
    for artifact in db.scalars(select(Artifact)):
        keys.add(media_key(artifact.storage_path))
        original = ((artifact.artifact_metadata or {}).get("extra") or {}).get("original_storage_path")
        if original:
            keys.add(media_key(original))
    return sorted(keys)


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def transfer_keys(keys: Iterable[str], local: LocalStorage, remote: S3Storage, direction: str) -> dict:
    if direction not in {"to-s3", "from-s3"}:
        raise ValueError("Invalid transfer direction")
    source, destination = (local, remote) if direction == "to-s3" else (remote, local)
    summary = {"copied": 0, "verified": 0, "bytes": 0}
    for key in keys:
        key = media_key(key)
        with TemporaryDirectory(prefix="musicai-transfer-") as temp:
            scratch = Path(temp)
            original = source.materialize(key, scratch / "source")
            expected = digest(original)
            try:
                existing = destination.materialize(key, scratch / "destination")
            except FileNotFoundError:
                if destination.remote:
                    remote.publish_file(key, original)
                else:
                    # Use a temporary file on the destination filesystem, then
                    # publish atomically. The stopped stack cannot race writes.
                    target = (local.root / key).resolve()
                    if not target.is_relative_to(local.root.resolve()):
                        raise ValueError(f"Invalid local destination: {key}")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with TemporaryDirectory(dir=target.parent) as staging:
                        staged = Path(staging) / "media"
                        with original.open("rb") as reader, staged.open("wb") as writer:
                            while chunk := reader.read(1024 * 1024):
                                writer.write(chunk)
                            writer.flush()
                            os.fsync(writer.fileno())
                        os.link(staged, target)
                summary["copied"] += 1
                existing = destination.materialize(key, scratch / "destination")
            if digest(existing) != expected:
                raise RuntimeError(f"Destination content differs for {key}; no overwrite performed")
            summary["verified"] += 1
            summary["bytes"] += original.stat().st_size
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("direction", choices=["to-s3", "from-s3"])
    parser.add_argument("--local-root", type=Path, required=True)
    args = parser.parse_args()

    from app.db.session import SessionLocal

    with SessionLocal() as db:
        keys = registered_keys(db)
    local = LocalStorage(args.local_root.resolve())
    with TemporaryDirectory(prefix="musicai-transfer-s3-") as temp:
        remote = S3Storage(Path(temp))
        print(transfer_keys(keys, local, remote, args.direction))


if __name__ == "__main__":
    main()
