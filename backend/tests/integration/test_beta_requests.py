from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.api.endpoints import beta_requests
from app.db import session as db_session
from app.models import BetaRequest


PATH = "/api/beta-requests"


def test_beta_requests_disabled_by_default(app_client, monkeypatch):
    client, _ = app_client
    monkeypatch.delenv("MUSICAI_BETA_REQUESTS", raising=False)

    assert client.post(PATH, json={"email": "tester@example.com"}).status_code == 404
    assert client.post(PATH, content="{").status_code == 404
    with db_session.SessionLocal() as db:
        assert db.scalars(select(BetaRequest)).all() == []


def test_beta_requests_concurrent_duplicates_are_indistinguishable(app_client, monkeypatch, caplog):
    client, _ = app_client
    monkeypatch.setenv("MUSICAI_BETA_REQUESTS", "1")

    with ThreadPoolExecutor(max_workers=2) as pool:
        mixed_case = pool.submit(client.post, PATH, json={"email": "  Tester@Example.com  "})
        lower_case = pool.submit(client.post, PATH, json={"email": "tester@example.com"})
        for response in (mixed_case.result(), lower_case.result()):
            assert response.status_code == 202
            assert response.content == b""
            assert "Set-Cookie" not in response.headers
            assert "Location" not in response.headers

    assert client.get(PATH).status_code == 405
    assert PATH not in client.get("/openapi.json").json()["paths"]
    assert "tester@example.com" not in caplog.text.lower()
    with db_session.SessionLocal() as db:
        request = db.scalars(select(BetaRequest)).one()
        assert request.email == "tester@example.com"
        assert request.created_at is not None


@pytest.mark.parametrize("payload", [
    '{"email":"private-invalid@example"}',
    '{"email":"private-valid@example.com","secret":"do-not-echo"}',
    '{"email":12345678}',
    '{"email":"private-incomplete@example.com"',
    '{}',
])
def test_invalid_beta_request_returns_fixed_error_without_submitted_data(app_client, monkeypatch, payload):
    client, _ = app_client
    monkeypatch.setenv("MUSICAI_BETA_REQUESTS", "1")

    response = client.post(PATH, content=payload, headers={"Content-Type": "application/json"})

    assert response.status_code == 422
    assert response.json() == {"detail": "Invalid email request"}
    with db_session.SessionLocal() as db:
        assert db.scalars(select(BetaRequest)).all() == []


def test_beta_request_storage_error_does_not_disclose_submitted_data(app_client, monkeypatch, caplog):
    client, _ = app_client
    email = "private-storage-error@example.com"
    monkeypatch.setenv("MUSICAI_BETA_REQUESTS", "1")

    def fail_to_save(db, email):
        raise SQLAlchemyError(f"Unable to save {email}")

    monkeypatch.setattr(beta_requests, "record_beta_request", fail_to_save)
    response = client.post(PATH, json={"email": email})

    assert response.status_code == 503
    assert response.json() == {"detail": "Could not save request"}
    assert email not in caplog.text
