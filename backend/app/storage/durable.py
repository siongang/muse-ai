"""Durable media keyed by the existing root-relative artifact paths.

Local paths used for conversion or model execution are private scratch in object mode.
"""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from contextlib import contextmanager

from app.storage.local_storage import LocalStorage


def media_key(value: str) -> str:
    key = Path(value)
    if key.is_absolute() or not key.parts or ".." in key.parts or ".attempts" in key.parts:
        raise ValueError("Invalid media key")
    return key.as_posix()


class S3Storage(LocalStorage):
    remote = True

    def __init__(self, root: Path):
        super().__init__(root)
        import boto3
        from botocore.config import Config

        self.bucket = os.environ["MUSICAI_S3_BUCKET"]
        self.client = boto3.client(
            "s3", endpoint_url=os.getenv("MUSICAI_S3_ENDPOINT"),
            config=Config(
                s3={"addressing_style": "path"},
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def publish_file(self, key: str, path: Path) -> None:
        with _transfer_errors():
            self.client.upload_file(str(path), self.bucket, media_key(key))

    def materialize(self, key: str, target: Path) -> Path:
        from botocore.exceptions import ClientError

        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            with _transfer_errors():
                self.client.download_file(self.bucket, media_key(key), str(target))
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"404", "NoSuchKey", "NotFound"}:
                raise FileNotFoundError(key) from exc
            raise
        return target

    def stat(self, key: str) -> tuple[int, str | None]:
        from botocore.exceptions import ClientError

        try:
            with _transfer_errors():
                metadata = self.client.head_object(Bucket=self.bucket, Key=media_key(key))
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"404", "NoSuchKey", "NotFound"}:
                raise FileNotFoundError(key) from exc
            raise
        return metadata["ContentLength"], metadata.get("ETag")

    def open_stream(self, key: str, byte_range: str | None = None):
        args = {"Bucket": self.bucket, "Key": media_key(key)}
        if byte_range:
            args["Range"] = byte_range
        with _transfer_errors():
            body = self.client.get_object(**args)["Body"]

        def chunks():
            try:
                yield from body.iter_chunks(chunk_size=65536)
            finally:
                body.close()

        return chunks()

    def publish_directory(self, directory: Path, prefix: str) -> None:
        for path in directory.rglob("*"):
            if path.is_file():
                self.publish_file(f"{prefix}/{path.relative_to(directory).as_posix()}", path)

    def delete_prefix(self, prefix: str) -> None:
        for page in self.client.get_paginator("list_objects_v2").paginate(
            Bucket=self.bucket, Prefix=media_key(prefix).rstrip("/") + "/"
        ):
            objects = [{"Key": obj["Key"]} for obj in page.get("Contents", [])]
            if objects:
                result = self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": objects})
                if result.get("Errors"):
                    raise OSError("Object storage could not delete all project files")


@contextmanager
def _transfer_errors():
    """Translate exhausted transport failures to the existing job retry policy."""
    from boto3.exceptions import RetriesExceededError, S3UploadFailedError
    from botocore.exceptions import ClientError, ConnectionError as BotocoreConnectionError, HTTPClientError

    try:
        yield
    except (BotocoreConnectionError, HTTPClientError, RetriesExceededError) as exc:
        raise ConnectionError("Object storage transfer interrupted") from exc
    except (ClientError, S3UploadFailedError) as exc:
        # The managed uploader wraps service errors; keep permanent failures,
        # such as permission and bucket errors, visible as terminal failures.
        error = exc if isinstance(exc, ClientError) else exc.__context__
        if isinstance(error, ClientError):
            status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode", 0)
            code = error.response.get("Error", {}).get("Code")
            if status == 429 or status >= 500 or code in {"SlowDown", "RequestTimeout"}:
                raise ConnectionError("Object storage temporarily unavailable") from exc
        raise


def get_durable_storage(root: Path) -> LocalStorage:
    backend = os.getenv("MUSICAI_STORAGE_BACKEND", "local")
    if backend == "local":
        return LocalStorage(root)
    if backend == "s3":
        return S3Storage(root)
    raise ValueError(f"Unknown storage backend: {backend}")


@contextmanager
def materialized_file(storage: LocalStorage, key: str):
    if storage.remote:
        with TemporaryDirectory(prefix="musicai-media-") as temp:
            yield storage.materialize(key, Path(temp) / Path(key).name)
    else:
        path = (storage.root / media_key(key)).resolve()
        if not path.is_relative_to(storage.root.resolve()) or not path.is_file():
            raise FileNotFoundError(key)
        yield path
