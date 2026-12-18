"""Stream durable media, preserving browser single-byte-range seeking."""
from pathlib import Path
from urllib.parse import quote
from mimetypes import guess_type

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, Response, StreamingResponse

from app.storage.durable import media_key


def media_response(storage, key: str, request: Request, media_type: str | None = None):
    key = media_key(key)
    filename = Path(key).name
    if not storage.remote:
        path = (storage.root / key).resolve()
        if not path.is_relative_to(storage.root.resolve()) or not path.is_file():
            raise HTTPException(404, "File not found")
        return FileResponse(path, filename=filename, media_type=media_type)

    try:
        size, etag = storage.stat(key)
    except FileNotFoundError as exc:
        raise HTTPException(404, "File not found") from exc
    headers = {
        "accept-ranges": "bytes",
        "content-disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
        "content-length": str(size),
    }
    if etag:
        headers["etag"] = etag
    byte_range = None
    status = 200
    requested = request.headers.get("range")
    if requested and request.headers.get("if-range", etag) == etag:
        try:
            unit, interval = requested.split("=", 1)
            first, last = interval.split("-", 1)
            if unit != "bytes" or "," in interval or size == 0:
                raise ValueError
            start = int(first) if first else max(0, size - int(last))
            end = min(int(last), size - 1) if first and last else size - 1
            if not 0 <= start <= end < size:
                raise ValueError
        except ValueError:
            return Response(status_code=416, headers={"content-range": f"bytes */{size}"})
        byte_range = f"bytes={start}-{end}"
        headers["content-range"] = f"bytes {start}-{end}/{size}"
        headers["content-length"] = str(end - start + 1)
        status = 206
    return StreamingResponse(storage.open_stream(key, byte_range), status_code=status, headers=headers,
                             media_type=media_type or guess_type(filename)[0] or "application/octet-stream")
