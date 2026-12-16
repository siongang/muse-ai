from unittest.mock import Mock

import pytest

from test_artifact_job_flow import FakeMidiProvider, _prepare_midi_source, _submit_midi_job


@pytest.mark.parametrize("provider_registered", [True, False], ids=["available", "removed"])
def test_completed_job_replay_preserves_published_result(
    app_client, dummy_audio_upload, monkeypatch, provider_registered
):
    from app.jobs import dispatcher
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    provider = FakeMidiProvider()
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    _, storage_root = app_client
    job_id = _submit_midi_job(client, root, source)

    first = job_tasks.process_audio_job.run(job_id)
    assert first["status"] == "succeeded"
    job_url = f"{root}/jobs/{job_id}"
    job_before = client.get(job_url).json()
    artifacts_before = client.get(f"{root}/artifacts").json()
    result_artifacts = [artifact for artifact in artifacts_before if artifact["producing_job_id"] == job_id]
    assert {artifact["type"] for artifact in result_artifacts} == {"midi_file", "note_events"}
    paths = [storage_root / artifact["storage_path"] for artifact in result_artifacts]
    files_before = [(path.read_bytes(), path.stat().st_mtime_ns) for path in paths]

    lookup = Mock(return_value=provider)
    if not provider_registered:
        lookup.side_effect = KeyError("Provider was removed after the first delivery")
    initialize = Mock(wraps=dispatcher.initialize_provider_registry)
    run_provider = Mock(wraps=provider.run)
    monkeypatch.setattr(dispatcher, "initialize_provider_registry", initialize)
    monkeypatch.setattr(ProviderRegistry, "get", lookup)
    monkeypatch.setattr(provider, "run", run_provider)

    assert job_tasks.process_audio_job.run(job_id) == first
    initialize.assert_not_called()
    lookup.assert_not_called()
    run_provider.assert_not_called()
    assert client.get(job_url).json() == job_before
    assert client.get(f"{root}/artifacts").json() == artifacts_before
    assert [(path.read_bytes(), path.stat().st_mtime_ns) for path in paths] == files_before
