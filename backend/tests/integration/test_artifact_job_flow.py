from __future__ import annotations

from uuid import UUID
from io import BytesIO
from pathlib import Path
import shutil
import subprocess
import wave

from mido import MidiFile
import pytest

from app.capabilities.base import ModelMetadata
from app.capabilities.provider_catalog import ProviderDescriptor
from app.capabilities.midi import MidiTranscriptionOutput, NoteEvent, SustainEvent
from app.capabilities.stems import StemFile, StemSeparationOutput


def _authored_midi(empty=False, pitch=60):
    # Format 0, 480 ticks/quarter, implicit 120 BPM. One half-second C4 or silence.
    events = b"" if empty else bytes([0, 0x90, pitch, 100, 0x83, 0x60, 0x80, pitch, 0])
    track = events + b"\x00\xff\x2f\x00"
    return (b"MThd\x00\x00\x00\x06\x00\x00\x00\x01\x01\xe0"
            + b"MTrk" + len(track).to_bytes(4, "big") + track)


class FakeStemProvider:
    provider_key = "demucs_htdemucs"
    capability = "stem_separation"

    @property
    def is_available(self):
        return True

    def run(self, input):
        input.output_dir.mkdir(parents=True, exist_ok=True)
        stem_path = input.output_dir / f"{input.audio_path.stem}.vocals.mp3"
        stem_path.write_bytes(b"stem")
        return StemSeparationOutput(
            stems=[StemFile(stem_name="vocals", output_path=stem_path, confidence=0.7)],
            sample_rate=44100,
            confidence=0.7,
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="fake_demucs",
                model_version="test",
                params_used={},
                processing_time_seconds=0.01,
            ),
        )


class FakeMidiProvider:
    provider_key = "basic_pitch_v2"
    capability = "midi_transcription"

    def __init__(self, empty_result=False, pitch=60):
        self.empty_result = empty_result
        self.pitch = pitch

    @property
    def is_available(self):
        return True

    def run(self, input):
        input.output_dir.mkdir(parents=True, exist_ok=True)
        midi_path = input.output_dir / f"{input.audio_path.stem}.mid"
        midi_path.write_bytes(_authored_midi(self.empty_result, self.pitch))
        notes = [] if self.empty_result else [
            NoteEvent(start_time=0.0, end_time=0.5, pitch=self.pitch, velocity=100, confidence=0.9)
        ]
        return MidiTranscriptionOutput(
            midi_path=midi_path,
            note_events=notes,
            note_count=len(notes),
            mean_confidence=0.9,
            confidence=0.9,
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="fake_basic_pitch",
                model_version="test",
                params_used={},
                processing_time_seconds=0.01,
            ),
        )


class FakeMultiStemProvider:
    provider_key = "demucs_htdemucs"
    capability = "stem_separation"

    @property
    def is_available(self):
        return True

    def run(self, input):
        input.output_dir.mkdir(parents=True, exist_ok=True)
        stems = []
        for stem_name in ("vocals", "drums"):
            stem_path = input.output_dir / f"{input.audio_path.stem}.{stem_name}.mp3"
            stem_path.write_bytes(stem_name.encode())
            stems.append(StemFile(stem_name=stem_name, output_path=stem_path, confidence=0.7))
        return StemSeparationOutput(
            stems=stems,
            sample_rate=44100,
            confidence=0.7,
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="fake_demucs",
                model_version="test",
                params_used={},
                processing_time_seconds=0.01,
            ),
        )


def _create_project(client):
    response = client.post("/api/projects", json={"name": "Test Project"})
    assert response.status_code == 201
    return response.json()["id"]


def _fake_convert(storage_root):
    def fake_convert(self, audio_id, original_path):
        converted_rel = f"audio/{audio_id}/converted.wav"
        converted_abs = storage_root / converted_rel
        converted_abs.parent.mkdir(parents=True, exist_ok=True)
        converted_abs.write_bytes(b"wav")
        return {
            "converted_path": converted_rel,
            "metadata": {"duration": 3.2, "sample_rate": 44100, "channels": 2},
        }

    return fake_convert


@pytest.mark.parametrize("value", ["", "0", "-1", "501", "1.5", "50MiB"])
def test_invalid_upload_limit_fails_closed(monkeypatch, value):
    from app.core import constants

    monkeypatch.setenv("MUSICAI_MAX_UPLOAD_MIB", value)
    with pytest.raises(ValueError, match="MUSICAI_MAX_UPLOAD_MIB"):
        constants._upload_limit_mib()


def test_upload_limit_excludes_multipart_framing(app_client, monkeypatch):
    from app.api.endpoints import project_artifacts
    from app.core import constants

    client, storage_root = app_client
    monkeypatch.delenv("MUSICAI_MAX_UPLOAD_MIB", raising=False)
    assert constants._upload_limit_mib() == 500
    monkeypatch.setenv("MUSICAI_MAX_UPLOAD_MIB", "1")
    limit = constants._upload_limit_mib() * 1024 * 1024
    monkeypatch.setattr(constants, "MAX_FILE_SIZE_BYTES", limit)
    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(storage_root))
    url = f"/api/projects/{_create_project(client)}/artifacts"
    for size, status in [(1024**2, 201), (1024**2 + 1, 413)]:
        response = client.post(f"{url}/source-audio", files={"file": ("test.wav", bytes(size))})
        assert response.status_code == status
    assert len(client.get(url).json()) == 1


def test_upload_creates_source_artifact(app_client, dummy_audio_upload, monkeypatch):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )

    project_id = _create_project(client)
    response = client.post(
        f"/api/projects/{project_id}/artifacts/source-audio",
        files={"file": dummy_audio_upload},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["artifact_id"]

    artifacts = client.get(f"/api/projects/{project_id}/artifacts")
    assert artifacts.status_code == 200
    artifact_items = artifacts.json()
    assert len(artifact_items) == 1
    assert artifact_items[0]["type"] == "audio_file"
    assert artifact_items[0]["metadata"]["channels"] == 2

    artifact_metadata = client.get(f"/api/projects/{project_id}/artifacts/{body['artifact_id']}")
    assert artifact_metadata.status_code == 200
    metadata_body = artifact_metadata.json()
    assert metadata_body["id"] == body["artifact_id"]
    assert metadata_body["storage_path"].endswith("converted.wav")
    assert metadata_body["file_size_bytes"] == len(b"wav")
    assert metadata_body["metadata"]["extra"]["original_file_size_bytes"] == len(b"fake-audio-content")

    artifact_download = client.get(f"/api/projects/{project_id}/artifacts/{body['artifact_id']}/download")
    assert artifact_download.status_code == 200
    assert artifact_download.content == b"wav"


@pytest.mark.parametrize("filename", ["converted.wav", "Converted.WAV"])
def test_upload_preserves_original_when_filename_matches_converted_output(app_client, monkeypatch, filename):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts

    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(storage_root))
    project_id = _create_project(client)
    artifacts_url = f"/api/projects/{project_id}/artifacts"
    original_bytes = b"original-wave-data"
    upload = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": (filename, original_bytes, "audio/wav")},
    )
    assert upload.status_code == 201
    body = upload.json()
    assert body["filename"] == filename

    result = client.get(f"{artifacts_url}/{body['artifact_id']}")
    assert result.status_code == 200
    artifact = result.json()
    original = artifact["metadata"]["extra"]
    assert original["filename"] == filename
    assert original["original_file_size_bytes"] == len(original_bytes)
    original_path = storage_root / original["original_storage_path"]
    converted_path = storage_root / artifact["storage_path"]
    assert converted_path.name == "converted.wav"
    assert original_path == converted_path.with_name("source.wav")
    assert original_path.read_bytes() == original_bytes
    assert converted_path.read_bytes() == b"wav"


@pytest.fixture
def require_ffmpeg():
    if not shutil.which("ffmpeg"):
        pytest.skip("requires FFmpeg")


@pytest.fixture
def make_webm(tmp_path, require_ffmpeg):
    if not shutil.which("ffprobe"):
        pytest.skip("requires FFprobe")

    def encode(output_format="webm", *, video=False, duration="0.2", live=False):
        output = tmp_path / f"fixture.{output_format}"
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440"]
        if video:
            cmd += ["-f", "lavfi", "-i", "color=size=16x16:rate=10", "-c:v", "libvpx"]
        if live:
            cmd += ["-live", "1"]
        cmd += ["-t", duration, "-c:a", "libopus", "-f", output_format, str(output)]
        subprocess.run(cmd, check=True, capture_output=True, timeout=10)
        return output.read_bytes()

    return encode


def test_upload_webm_creates_canonical_audio_artifact(app_client, make_webm):
    client, storage_root = app_client
    audio = make_webm()
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": ("Piano recording.WeBM", audio, "application/octet-stream")},
    )
    assert response.status_code == 201, response.text
    upload = response.json()
    assert upload["format"] == ".webm"
    assert upload["filename"] == "Piano_recording.WeBM"
    assert upload["duration"] == pytest.approx(0.2, abs=0.02)

    artifact = client.get(f"{artifacts_url}/{upload['artifact_id']}").json()
    assert artifact["type"] == "audio_file"
    assert artifact["parent_artifact_id"] is None
    assert artifact["storage_path"].endswith("/converted.wav")
    original_path = storage_root / artifact["metadata"]["extra"]["original_storage_path"]
    assert original_path.read_bytes() == audio
    download = client.get(artifact["download_url"])
    assert download.status_code == 200
    with wave.open(BytesIO(download.content)) as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) == (44100, 2, 2)
        assert wav.getnframes() > 0


@pytest.mark.parametrize("output_format, video", [("webm", True), ("matroska", False)])
def test_upload_rejects_non_audio_webm(app_client, make_webm, output_format, video):
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": ("recording.webm", make_webm(output_format, video=video), "audio/webm")},
    )
    assert response.status_code == 422, response.text
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*/*")) == []


@pytest.mark.parametrize("filename", ["broken.webm", " .webm"])
def test_upload_rejects_invalid_webm(app_client, filename):
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": (filename, b"invalid data", "audio/webm")},
    )
    assert response.status_code == 422, response.text
    assert "Expected a valid WebM audio file" in response.json()["detail"]
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*/*")) == []


def test_upload_handles_webm_probe_timeout(app_client, monkeypatch):
    from app.audio_engine.converter import audio_converter

    def time_out(cmd, **kwargs):
        assert cmd[0] == "ffprobe"
        assert kwargs["timeout"] == 10
        raise subprocess.TimeoutExpired(cmd, kwargs["timeout"])

    monkeypatch.setattr(audio_converter.subprocess, "run", time_out)
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    header_only = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": ("timeout.webm", header_only, "audio/webm")},
    )
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == "Checking WebM audio timed out. Try a shorter recording."
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


@pytest.mark.parametrize("extra_frames", [0, 1])
def test_upload_checks_wav_limit_at_decoded_sample_boundary(app_client, monkeypatch, require_ffmpeg, extra_frames):
    from app.audio_engine.converter import audio_converter

    monkeypatch.setattr(audio_converter, "MAX_AUDIO_DURATION_SECONDS", 60)
    original = BytesIO()
    with wave.open(original, "wb") as wav:
        wav.setparams((2, 2, 44100, 0, "NONE", "not compressed"))
        wav.writeframes(b"\x00" * (4 * (44100 * 60 + extra_frames)))

    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": ("canonical.wav", original.getvalue(), "audio/wav")},
    )
    if extra_frames:
        assert response.status_code == 422, response.text
        assert response.json()["detail"] == "Recording exceeds the 1-minute limit."
        assert client.get(artifacts_url).json() == []
        assert list(storage_root.glob("audio/*")) == []
    else:
        assert response.status_code == 201, response.text
        assert response.json()["duration"] == 60
        [artifact] = client.get(artifacts_url).json()
        original_path = storage_root / artifact["metadata"]["extra"]["original_storage_path"]
        assert original_path.read_bytes() == original.getvalue()


def test_upload_bounds_webm_without_declared_duration(app_client, make_webm, monkeypatch):
    from app.audio_engine.converter import audio_converter

    original = make_webm(duration="61", live=True)
    run = subprocess.run
    decoded_frames = []

    def record_conversion_output(cmd, **kwargs):
        result = run(cmd, **kwargs)
        if cmd[0] == "ffmpeg":
            with wave.open(cmd[-1], "rb") as wav:
                decoded_frames.append(wav.getnframes())
        return result

    monkeypatch.setattr(audio_converter, "MAX_AUDIO_DURATION_SECONDS", 60)
    monkeypatch.setattr(audio_converter.subprocess, "run", record_conversion_output)
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": ("live.webm", original, "audio/webm")},
    )
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == "Recording exceeds the 1-minute limit."
    assert decoded_frames == [60 * 44100 + 1]
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


@pytest.mark.parametrize("extension", ["wav", "webm"])
def test_upload_rejects_truncated_audio(app_client, make_webm, extension):
    if extension == "wav":
        original = BytesIO()
        with wave.open(original, "wb") as wav:
            wav.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
            wav.writeframes(b"\x00" * 44100)
        truncated = original.getvalue()[:-100]
    else:
        truncated = make_webm(live=True)[:-100]
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(
        f"{artifacts_url}/source-audio",
        files={"file": (f"truncated.{extension}", truncated, "application/octet-stream")},
    )
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == "Could not decode audio. The file may be corrupt or unsupported."
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


def test_upload_cleans_up_partial_conversion_on_timeout(app_client, dummy_audio_upload, monkeypatch):
    from app.audio_engine.converter import audio_converter

    def time_out(cmd, **kwargs):
        assert cmd[0] == "ffmpeg"
        assert kwargs["timeout"] == 60
        Path(cmd[-1]).write_bytes(b"partial PCM")
        raise subprocess.TimeoutExpired(cmd, kwargs["timeout"])

    monkeypatch.setattr(audio_converter.subprocess, "run", time_out)
    client, storage_root = app_client
    artifacts_url = f"/api/projects/{_create_project(client)}/artifacts"
    response = client.post(f"{artifacts_url}/source-audio", files={"file": dummy_audio_upload})
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == "Audio conversion timed out. Try a shorter recording."
    assert client.get(artifacts_url).json() == []
    assert list(storage_root.glob("audio/*")) == []


def test_waveform_endpoint_returns_waveform_data(app_client, dummy_audio_upload, monkeypatch):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint
    from app.services.waveform_service import WaveformService

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )

    def fake_get_waveform_data(self, artifact_id, audio_path, level=512):
        assert isinstance(artifact_id, UUID)
        assert audio_path.exists()
        return {
            "artifact_id": str(artifact_id),
            "level": level,
            "duration": 3.2,
            "channels": 2,
            "peaks": [{"min": -0.25, "max": 0.5}],
        }

    monkeypatch.setattr(WaveformService, "get_waveform_data", fake_get_waveform_data)

    project_id = _create_project(client)
    upload = client.post(
        f"/api/projects/{project_id}/artifacts/source-audio",
        files={"file": dummy_audio_upload},
    )
    assert upload.status_code == 201
    artifact_id = upload.json()["artifact_id"]

    waveform = client.get(f"/api/projects/{project_id}/artifacts/{artifact_id}/waveform")
    assert waveform.status_code == 200
    waveform_body = waveform.json()
    assert waveform_body["artifact_id"] == artifact_id
    assert waveform_body["level"] == 512
    assert waveform_body["channels"] == 2
    assert waveform_body["peaks"] == [{"min": -0.25, "max": 0.5}]


def test_job_flow_creates_output_artifacts(app_client, dummy_audio_upload, monkeypatch):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )

    original_get = ProviderRegistry.get

    def fake_get(cls, capability, provider_key):
        if capability == "stem_separation":
            return FakeStemProvider()
        if capability == "midi_transcription":
            return FakeMidiProvider()
        return original_get(capability, provider_key)

    monkeypatch.setattr(ProviderRegistry, "get", classmethod(fake_get))
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: True))
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", lambda job_id: {"job_id": job_id})

    project_id = _create_project(client)
    upload = client.post(f"/api/projects/{project_id}/artifacts/source-audio", files={"file": dummy_audio_upload})
    assert upload.status_code == 201
    source_artifact_id = upload.json()["artifact_id"]

    create_job = client.post(
        f"/api/projects/{project_id}/jobs",
        json={
            "capability": "stem_separation",
            "input": {"input_artifact_id": source_artifact_id},
            "params": {},
        },
    )
    assert create_job.status_code == 201
    job_id = create_job.json()["job_id"]

    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "succeeded"

    job = client.get(f"/api/projects/{project_id}/jobs/{job_id}")
    assert job.status_code == 200
    job_body = job.json()
    artifact_ids = job_body["output"]["artifact_ids"]
    assert len(artifact_ids) == 1

    artifact = client.get(f"/api/projects/{project_id}/artifacts/{artifact_ids[0]}")
    assert artifact.status_code == 200
    assert artifact.json()["type"] == "stem_audio"


@pytest.mark.parametrize("empty_result", [False, True])
def test_midi_job_publishes_playback_artifacts(app_client, dummy_audio_upload, monkeypatch, empty_result):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", lambda job_id: {"job_id": job_id})

    original_get = ProviderRegistry.get

    def fake_get(cls, capability, provider_key):
        if capability == "midi_transcription":
            return FakeMidiProvider(empty_result)
        return original_get(capability, provider_key)

    monkeypatch.setattr(ProviderRegistry, "get", classmethod(fake_get))
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: True))

    project_id = _create_project(client)
    upload = client.post(f"/api/projects/{project_id}/artifacts/source-audio", files={"file": dummy_audio_upload})
    assert upload.status_code == 201
    source_artifact_id = upload.json()["artifact_id"]

    create_job = client.post(
        f"/api/projects/{project_id}/jobs",
        json={
            "type": "midi_conversion",
            "input": {"input_artifact_id": source_artifact_id},
            "params": {},
        },
    )
    assert create_job.status_code == 201
    assert create_job.json()["capability"] == "midi_transcription"
    job_id = create_job.json()["job_id"]
    first = job_tasks.process_audio_job.run(job_id)
    assert first["status"] == "succeeded"

    outputs = {}
    for artifact_id in first["output_artifact_ids"]:
        path = f"/api/projects/{project_id}/artifacts/{artifact_id}"
        artifact = client.get(path).json()
        assert artifact["parent_artifact_id"] == source_artifact_id
        assert artifact["producing_job_id"] == job_id
        assert artifact["project_id"] == project_id
        assert artifact["metadata"]["model_provider_key"] == "basic_pitch_v2"
        assert artifact["metadata"]["model_name"] == "fake_basic_pitch"
        assert artifact["metadata"]["model_version"] == "test"
        assert artifact["metadata"]["processing_time_seconds"] == 0.01
        assert artifact["metadata"]["confidence"] == 0.9
        outputs[artifact["type"]] = client.get(f"{path}/download")
    midi = MidiFile(file=BytesIO(outputs["midi_file"].content))
    assert midi.type == 0
    assert len(midi.tracks) == 1
    assert midi.tracks[0][-1].type == "end_of_track"
    note_messages = [msg for msg in midi.tracks[0] if msg.type in {"note_on", "note_off"}]
    assert len(note_messages) == (0 if empty_result else 2)
    assert midi.length == (0.0 if empty_result else 0.5)
    assert outputs["note_events"].json() == {
        "schema_version": 1,
        "duration_seconds": 3.2,
        "note_end_semantics": "unknown",
        "notes": [] if empty_result else [{"id": "note-0", "pitch": 60, "start_time": 0.0, "end_time": 0.5,
                                           "velocity": 100, "confidence": 0.9}],
        "sustain": [],
    }


def _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider):
    client, storage_root = app_client
    from app.api.endpoints import project_artifacts
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    monkeypatch.setattr(project_artifacts.AudioConversionService, "convert_audio_file", _fake_convert(storage_root))
    monkeypatch.setattr(ProviderRegistry, "get", classmethod(lambda *_: provider))
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: True))
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", lambda job_id: None)
    project_id = _create_project(client)
    root = f"/api/projects/{project_id}"
    source = client.post(f"{root}/artifacts/source-audio", files={"file": dummy_audio_upload}).json()["artifact_id"]
    return client, root, source


def _submit_midi_job(client, root, source):
    response = client.post(f"{root}/jobs", json={
        "capability": "midi_transcription", "input": {"input_artifact_id": source},
    })
    assert response.status_code == 201
    return response.json()["job_id"]


@pytest.mark.parametrize(
    "artifact_type, same_project, expected_status",
    [("stem_audio", True, 201), ("midi_file", True, 422), ("midi_file", False, 404)],
)
def test_midi_submission_checks_artifact_type_after_ownership(
    app_client, dummy_audio_upload, monkeypatch, artifact_type, same_project, expected_status
):
    from app.artifacts.schemas import ArtifactType
    from app.artifacts.service import ArtifactService
    from app.db import session as db_session
    from app.tasks import job_tasks

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    project_id = root.rsplit("/", 1)[1] if same_project else _create_project(client)
    with db_session.SessionLocal() as db:
        artifact = ArtifactService(db).create(
            artifact_type=ArtifactType(artifact_type),
            project_id=UUID(project_id),
            parent_artifact_id=UUID(source) if same_project else None,
            storage_path="test/derived",
        )
        artifact_id = str(artifact.id)
        db.commit()
    enqueued = []
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", enqueued.append)

    response = client.post(f"{root}/jobs", json={
        "capability": "midi_transcription", "input": {"input_artifact_id": artifact_id},
    })

    assert response.status_code == expected_status
    if expected_status == 201:
        assert enqueued == [response.json()["job_id"]]
    else:
        assert enqueued == []
        assert client.get(f"{root}/jobs").json() == []


@pytest.mark.parametrize("worker_status", [None, "running", "succeeded"])
def test_enqueue_failure_only_marks_jobs_that_are_still_queued(
    app_client, dummy_audio_upload, monkeypatch, worker_status
):
    from app.db import session as db_session
    from app.services.job_service import JobService
    from app.tasks import job_tasks

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())

    def fail_enqueue(job_id):
        if worker_status == "running":
            with db_session.SessionLocal() as db:
                JobService(db).update_job_status(UUID(job_id), "running", progress=0.2)
        elif worker_status == "succeeded":
            assert job_tasks.process_audio_job.run(job_id)["status"] == "succeeded"
        raise RuntimeError("broker details")

    monkeypatch.setattr(job_tasks.process_audio_job, "delay", fail_enqueue)
    response = client.post(f"{root}/jobs", json={
        "capability": "midi_transcription", "input": {"input_artifact_id": source},
    })

    assert response.status_code == 201
    created = response.json()
    persisted = client.get(f"{root}/jobs/{created['job_id']}").json()
    assert persisted == created
    assert created["status"] == (worker_status or "failed")
    if worker_status is None:
        assert persisted["error_message"] == "The processing queue could not accept this job."
    else:
        assert persisted["error_message"] is None
    if worker_status == "running":
        assert persisted["progress"] == 0.2
    elif worker_status == "succeeded":
        assert len(persisted["output"]["artifact_ids"]) == 2


def test_midi_job_keeps_provider_selected_at_submission(app_client, dummy_audio_upload, monkeypatch):
    from app.core.constants import DEFAULT_PROVIDERS
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    basic_pitch = FakeMidiProvider()
    transkun = FakeMidiProvider()
    transkun.provider_key = "transkun_v2"
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, transkun)
    providers = {provider.provider_key: provider for provider in (basic_pitch, transkun)}
    monkeypatch.setattr(ProviderRegistry, "get", classmethod(lambda cls, capability, key: providers[key]))
    monkeypatch.setitem(DEFAULT_PROVIDERS, "midi_transcription", transkun.provider_key)

    job_id = _submit_midi_job(client, root, source)
    monkeypatch.setitem(DEFAULT_PROVIDERS, "midi_transcription", basic_pitch.provider_key)

    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "succeeded"
    for artifact_id in result["output_artifact_ids"]:
        artifact = client.get(f"{root}/artifacts/{artifact_id}").json()
        assert artifact["metadata"]["model_provider_key"] == transkun.provider_key
    job = client.get(f"{root}/jobs/{job_id}").json()
    assert job["params"]["provider_key"] == job["provider_key"] == transkun.provider_key


@pytest.mark.parametrize("invalid", [
    "nan_note", "reversed_note", "negative_pedal", "count", "semantics",
    "midi_header", "midi_truncated", "midi_event", "outside_job",
])
def test_invalid_midi_provider_output_publishes_no_artifacts(
    app_client, dummy_audio_upload, monkeypatch, invalid
):
    class InvalidProvider(FakeMidiProvider):
        def run(self, input):
            output = super().run(input)
            if invalid == "nan_note":
                output.note_events[0].start_time = float("nan")
            elif invalid == "reversed_note":
                output.note_events[0].end_time = 0.0
            elif invalid == "negative_pedal":
                output.sustain = [SustainEvent.model_construct(time=-1, value=127)]
            elif invalid == "count":
                output.note_count = 99
            elif invalid == "semantics":
                output.note_end_semantics = "inferred"
            elif invalid == "midi_header":
                output.midi_path.write_bytes(b"midi")
            elif invalid == "midi_truncated":
                output.midi_path.write_bytes(_authored_midi()[:-2])
            elif invalid == "midi_event":
                data = bytearray(_authored_midi())
                data[24] = 255  # note number, outside the MIDI data-byte range
                output.midi_path.write_bytes(data)
            elif invalid == "outside_job":
                output.midi_path = input.audio_path
            return output

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, InvalidProvider())
    from app.tasks import job_tasks
    job_id = _submit_midi_job(client, root, source)
    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "failed"
    job = client.get(f"{root}/jobs/{job_id}").json()
    assert job["status"] == "failed"
    assert not (job.get("output") or {}).get("artifact_ids")
    assert [artifact["id"] for artifact in client.get(f"{root}/artifacts").json()] == [source]


def test_distinct_transcription_rerun_preserves_prior_artifacts(
    app_client, dummy_audio_upload, monkeypatch
):
    provider = FakeMidiProvider()
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    from app.tasks import job_tasks

    def run_and_read():
        job_id = _submit_midi_job(client, root, source)
        result = job_tasks.process_audio_job.run(job_id)
        assert result["status"] == "succeeded"
        records = {}
        for artifact_id in result["output_artifact_ids"]:
            endpoint = f"{root}/artifacts/{artifact_id}"
            record = client.get(endpoint).json()
            assert record["producing_job_id"] == job_id
            assert record["parent_artifact_id"] == source
            records[artifact_id] = (record, client.get(f"{endpoint}/download").content)
        return records

    first = run_and_read()
    provider.pitch = 67
    second = run_and_read()
    assert first.keys().isdisjoint(second.keys())
    assert {r[0]["storage_path"] for r in first.values()}.isdisjoint(
        {r[0]["storage_path"] for r in second.values()}
    )
    for artifact_id, (record, content) in first.items():
        endpoint = f"{root}/artifacts/{artifact_id}"
        assert client.get(endpoint).json() == record
        assert client.get(f"{endpoint}/download").content == content
    assert len(client.get(f"{root}/artifacts").json()) == 5
    assert next(r[1] for r in first.values() if r[0]["type"] == "midi_file") != next(
        r[1] for r in second.values() if r[0]["type"] == "midi_file"
    )


@pytest.mark.parametrize("semantics", ["key_release", "pedal_extended", "unknown"])
def test_note_ending_semantics_and_pedal_survive_publication(
    app_client, dummy_audio_upload, monkeypatch, semantics
):
    class PedalProvider(FakeMidiProvider):
        def run(self, input):
            output = super().run(input)
            output.note_end_semantics = semantics
            output.sustain = [SustainEvent(time=0, value=127), SustainEvent(time=0.75, value=0)]
            output.confidence = None
            output.mean_confidence = None
            return output

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, PedalProvider())
    from app.tasks import job_tasks
    job_id = _submit_midi_job(client, root, source)
    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "succeeded"
    for artifact_id in result["output_artifact_ids"]:
        endpoint = f"{root}/artifacts/{artifact_id}"
        record = client.get(endpoint).json()
        assert record["metadata"]["confidence"] is None
        if record["type"] == "note_events":
            notes = client.get(f"{endpoint}/download").json()
            assert notes["note_end_semantics"] == semantics
            assert notes["sustain"] == [{"time": 0.0, "value": 127}, {"time": 0.75, "value": 0}]
            assert notes["notes"][0]["end_time"] == 0.5




def test_failed_job_rolls_back_flushed_artifacts(app_client, dummy_audio_upload, monkeypatch):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint
    from app.artifacts.service import ArtifactService
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", lambda job_id: {"job_id": job_id})

    original_get = ProviderRegistry.get

    def fake_get(cls, capability, provider_key):
        if capability == "stem_separation":
            return FakeMultiStemProvider()
        return original_get(capability, provider_key)

    monkeypatch.setattr(ProviderRegistry, "get", classmethod(fake_get))
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: True))

    original_create = ArtifactService.create
    create_calls = {"count": 0}

    def flaky_create(self, *args, **kwargs):
        artifact = original_create(self, *args, **kwargs)
        if kwargs.get("artifact_type").value == "stem_audio":
            create_calls["count"] += 1
            if create_calls["count"] == 2:
                raise RuntimeError("simulated artifact persistence failure")
        return artifact

    monkeypatch.setattr(ArtifactService, "create", flaky_create)

    project_id = _create_project(client)
    upload = client.post(f"/api/projects/{project_id}/artifacts/source-audio", files={"file": dummy_audio_upload})
    assert upload.status_code == 201
    source_artifact_id = upload.json()["artifact_id"]

    create_job = client.post(
        f"/api/projects/{project_id}/jobs",
        json={
            "capability": "stem_separation",
            "input": {"input_artifact_id": source_artifact_id},
            "params": {},
        },
    )
    assert create_job.status_code == 201
    job_id = create_job.json()["job_id"]

    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "failed"

    job = client.get(f"/api/projects/{project_id}/jobs/{job_id}")
    assert job.status_code == 200
    assert job.json()["status"] == "failed"

    artifacts = client.get(f"/api/projects/{project_id}/artifacts")
    assert artifacts.status_code == 200
    artifact_items = artifacts.json()
    assert len(artifact_items) == 1
    assert artifact_items[0]["id"] == source_artifact_id


def test_capability_discovery_exposes_registered_defaults(app_client):
    client, _storage_root = app_client

    capabilities = client.get("/api/capabilities")
    assert capabilities.status_code == 200
    capability_items = {item["name"]: item for item in capabilities.json()}
    assert "stem_separation" in capability_items
    assert capability_items["stem_separation"]["default_provider_key"] == "demucs_htdemucs"
    assert "demucs_htdemucs" in capability_items["stem_separation"]["registered_provider_keys"]

    providers = client.get("/api/capabilities/midi_transcription/providers")
    assert providers.status_code == 200
    provider_items = {item["provider_key"]: item for item in providers.json()}
    assert "basic_pitch_v2" in provider_items
    assert provider_items["basic_pitch_v2"]["capability"] == "midi_transcription"


def test_job_creation_rejects_invalid_capability_params(app_client, dummy_audio_upload, monkeypatch):
    client, storage_root = app_client

    from app.api.endpoints import project_artifacts as project_artifacts_endpoint

    monkeypatch.setattr(
        project_artifacts_endpoint.AudioConversionService,
        "convert_audio_file",
        _fake_convert(storage_root),
    )

    project_id = _create_project(client)
    upload = client.post(f"/api/projects/{project_id}/artifacts/source-audio", files={"file": dummy_audio_upload})
    assert upload.status_code == 201
    source_artifact_id = upload.json()["artifact_id"]

    invalid_stems = client.post(
        f"/api/projects/{project_id}/jobs",
        json={
            "capability": "stem_separation",
            "input": {"input_artifact_id": source_artifact_id},
            "params": {"stems_requested": ["vocals", "banjo"]},
        },
    )
    assert invalid_stems.status_code == 422

    invalid_midi_param = client.post(
        f"/api/projects/{project_id}/jobs",
        json={
            "capability": "midi_transcription",
            "input": {"input_artifact_id": source_artifact_id},
            "params": {"minimum_note_length_seconds": 0, "unexpected": True},
        },
    )
    assert invalid_midi_param.status_code == 422


def test_handler_rejects_source_from_another_project(app_client, dummy_audio_upload, monkeypatch):
    provider = FakeMidiProvider()
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, provider)
    other_project = _create_project(client)
    job_id = _submit_midi_job(client, root, source)
    from app.db import session as db_session
    from app.services.job_service import JobService
    from app.tasks import job_tasks
    # Simulate a malformed persisted job; the HTTP layer normally rejects this combination.
    with db_session.SessionLocal() as db:
        job = JobService(db).get_job(UUID(job_id))
        job.project_id = UUID(other_project)
        db.commit()
    result = job_tasks.process_audio_job.run(job_id)
    assert result['status'] == 'failed'
    assert 'job project' in result['error']
    assert [a['id'] for a in client.get(f'{root}/artifacts').json()] == [source]
    assert client.get(f'/api/projects/{other_project}/artifacts').json() == []


@pytest.mark.parametrize("capability", ["stem_separation", "midi_transcription"])
@pytest.mark.parametrize("outcome", ["queued", "unavailable", "broker_failure"])
@pytest.mark.parametrize("isolated", [False, True])
def test_http_and_agent_share_submission_policy(
    app_client, dummy_audio_upload, monkeypatch, capability, outcome, isolated,
):
    from app.agent.tools.convert_to_midi_tool import ConvertToMidiTool
    from app.agent.tools.separate_stems_tool import SeparateStemsTool
    from app.artifacts.service import ArtifactService
    from app.core.constants import DEFAULT_PROVIDERS
    from app.db.session import SessionLocal
    from app.services.job_service import JobService
    from app.tasks import job_tasks

    catalog_availability = ProviderDescriptor.is_available
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    provider_key = "transkun_v2" if capability == "midi_transcription" else "demucs_htdemucs"
    if isolated:
        from app.capabilities import provider_catalog

        monkeypatch.setenv("MUSICAI_ISOLATED_WORKERS", "1")
        monkeypatch.setattr(provider_catalog, "worker_available", lambda key: (
            key == provider_key and outcome != "unavailable"
        ))
        # _prepare_midi_source patches is_available; restore the real catalog
        # property so this variant exercises worker-derived availability.
        monkeypatch.setattr(ProviderDescriptor, "is_available", catalog_availability)
    else:
        monkeypatch.setattr(ProviderDescriptor, "is_available", property(lambda _: outcome != "unavailable"))
    monkeypatch.setitem(DEFAULT_PROVIDERS, capability, provider_key)
    enqueued = []

    def enqueue(job_id):
        enqueued.append(job_id)
        if outcome == "broker_failure":
            raise ConnectionError("simulated Redis failure")

    if isolated:
        from app.capabilities.worker_runtime import provider_queue

        def apply_async(*, args, queue):
            assert queue == provider_queue(provider_key)
            enqueue(args[0])

        monkeypatch.setattr(job_tasks.process_audio_job, "apply_async", apply_async)
    else:
        monkeypatch.setattr(job_tasks.process_audio_job, "delay", enqueue)
    response = client.post(f"{root}/jobs", json={
        "capability": capability, "input": {"input_artifact_id": source},
    })
    tool_class = ConvertToMidiTool if capability == "midi_transcription" else SeparateStemsTool
    with SessionLocal() as db:
        result = tool_class(JobService(db), ArtifactService(db)).execute(source)

    if outcome == "unavailable":
        assert response.status_code == 503
        assert result == {"status": "unavailable"}
        assert not enqueued
        assert client.get(f"{root}/jobs").json() == []
        return

    assert response.status_code == 201
    assert enqueued == [response.json()["job_id"], result["job_id"]]
    if capability == "midi_transcription":
        monkeypatch.setitem(DEFAULT_PROVIDERS, capability, "basic_pitch_v2")
    http_job, agent_job = [client.get(f"{root}/jobs/{job_id}").json() for job_id in enqueued]
    assert http_job["params"] == agent_job["params"]
    assert http_job["params"]["provider_key"] == provider_key
    assert http_job["provider_key"] == agent_job["provider_key"] == provider_key
    expected_status = "failed" if outcome == "broker_failure" else "queued"
    assert http_job["status"] == agent_job["status"] == result["status"] == expected_status
    assert http_job["error_message"] == agent_job["error_message"]
    if outcome == "broker_failure":
        assert result["message"] == http_job["error_message"]


def test_transkun_rejects_custom_threshold_before_enqueue(app_client, dummy_audio_upload, monkeypatch):
    from app.tasks import job_tasks

    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, FakeMidiProvider())
    enqueued = []
    monkeypatch.setattr(job_tasks.process_audio_job, "delay", enqueued.append)

    response = client.post(f"{root}/jobs", json={
        "capability": "midi_transcription",
        "input": {"input_artifact_id": source},
        "params": {"provider_key": "transkun_v2", "onset_threshold": 0.6},
    })

    assert response.status_code == 422
    assert not enqueued
    assert client.get(f"{root}/jobs").json() == []


def _submit_bar_job(client, root, midi_id):
    return client.post(f"{root}/jobs", json={
        "capability": "bar_timing",
        "input": {"input_artifact_id": midi_id},
        "params": {"provider_key": "duet"},
    })


def _transcribe_for_bars(app_client, dummy_audio_upload, monkeypatch, *, enabled, broker_fails=False):
    from app.capabilities.provider_catalog import PROVIDERS
    from app.jobs import dispatcher
    from app.tasks import job_tasks

    transkun = FakeMidiProvider()
    transkun.provider_key = "transkun_v2"
    client, root, source = _prepare_midi_source(app_client, dummy_audio_upload, monkeypatch, transkun)
    monkeypatch.setattr(ProviderDescriptor, "is_available", property(
        lambda self: enabled or self.provider_key != "duet",
    ))
    monkeypatch.setattr(dispatcher, "duet_available", lambda: enabled)
    monkeypatch.setitem(dispatcher.DEFAULT_PROVIDERS, "midi_transcription", "transkun_v2")
    assert PROVIDERS[("bar_timing", "duet")].is_available == enabled
    job_id = _submit_midi_job(client, root, source)

    enqueued = []

    def enqueue_after_midi_commit(bar_job_id):
        bar_job = client.get(f"{root}/jobs/{bar_job_id}").json()
        assert client.get(f"{root}/jobs/{job_id}").json()["status"] == "succeeded"
        assert client.get(f"{root}/artifacts/{bar_job['input']['input_artifact_id']}").status_code == 200
        enqueued.append(bar_job_id)
        if broker_fails:
            raise RuntimeError("broker unavailable")

    monkeypatch.setattr(job_tasks.process_audio_job, "delay", enqueue_after_midi_commit)
    result = job_tasks.process_audio_job.run(job_id)
    assert result["status"] == "succeeded"
    midi_id = next(
        row["id"] for row in client.get(f"{root}/artifacts", params={"artifact_type": "midi_file"}).json()
    )
    assert job_tasks.process_audio_job.run(job_id) == result
    assert len(enqueued) == int(enabled)
    return client, root, source, midi_id, enqueued


@pytest.mark.parametrize("broker_fails", [False, True])
def test_transkun_publication_enqueues_duet_once(
    app_client, dummy_audio_upload, monkeypatch, broker_fails,
):
    client, root, _, midi_id, enqueued = _transcribe_for_bars(
        app_client, dummy_audio_upload, monkeypatch, enabled=True, broker_fails=broker_fails,
    )
    params = {"job_type": "bar_timing", "input_artifact_id": midi_id}
    jobs = client.get(f"{root}/jobs", params=params).json()
    assert [job["job_id"] for job in jobs] == enqueued
    assert jobs[0]["provider_key"] == "duet"
    assert jobs[0]["status"] == ("failed" if broker_fails else "queued")
    jobs = client.get(f"{root}/jobs", params={**params, "input_artifact_id": str(UUID(int=0))})
    assert jobs.json() == []


def test_bar_timing_checks_scope_and_opt_in(app_client, dummy_audio_upload, monkeypatch):
    client, root, source, midi_id, _ = _transcribe_for_bars(
        app_client, dummy_audio_upload, monkeypatch, enabled=False,
    )
    other_root = f"/api/projects/{_create_project(client)}"
    providers = client.get("/api/capabilities/bar_timing/providers").json()
    assert [(item["provider_key"], item["is_default"], item["is_available"]) for item in providers] == [
        ("duet", False, False),
    ]
    assert _submit_bar_job(client, root, source).status_code == 422
    assert _submit_bar_job(client, other_root, midi_id).status_code == 404
    assert _submit_bar_job(client, root, midi_id).status_code == 503
    assert client.get(f"{root}/jobs", params={"job_type": "bar_timing"}).json() == []


@pytest.mark.parametrize("outcome", ["measures", "empty", "overlap", "outside_source", "unreadable_midi", "inference_failure"])
def test_bar_timing_publishes_only_valid_derived_maps(app_client, dummy_audio_upload, monkeypatch, outcome):
    from app.capabilities.bar_timing import BarMap, BarTimingOutput, Measure
    from app.providers.registry import ProviderRegistry
    from app.tasks import job_tasks

    client, root, _, midi_id, enqueued = _transcribe_for_bars(
        app_client, dummy_audio_upload, monkeypatch, enabled=True,
    )
    job_id = enqueued[0]
    midi = client.get(f"{root}/artifacts/{midi_id}").json()
    midi_download = midi["download_url"]
    if outcome == "unreadable_midi":
        _, storage = app_client
        (storage / midi["storage_path"]).write_bytes(b"invalid MIDI")
    original_bytes = client.get(midi_download).content
    measures = [
        Measure(number=0, start=0.05, end=0.2, meter="4/4"),
        Measure(number=2, start=0.25, end=0.48, meter="6/8"),
    ]

    class FakeDuetProvider:
        is_available = True

        def run(self, input):
            assert input.duration_seconds == 0.5
            assert input.midi_path.read_bytes() == original_bytes
            if outcome == "inference_failure":
                raise RuntimeError("model failed")
            if outcome == "overlap":
                measures[1].start = 0.1
            if outcome == "outside_source":
                measures[1].end = 0.7
            return BarTimingOutput(
                confidence=None,
                model_metadata=ModelMetadata(
                    provider_key="duet", model_name="DuET", model_version="test",
                    processing_time_seconds=0.01,
                ),
                bar_map=BarMap.model_construct(measures=[] if outcome == "empty" else measures),
            )

    monkeypatch.setattr(ProviderRegistry, "get", classmethod(lambda *_: FakeDuetProvider()))
    outcome_result = job_tasks.process_audio_job.run(job_id)
    job = client.get(f"{root}/jobs/{job_id}").json()
    result_artifacts = client.get(f"{root}/artifacts", params={
        "artifact_type": "bar_map", "parent_artifact_id": midi_id,
    }).json()
    if outcome in {"empty", "measures"}:
        assert outcome_result["status"] == job["status"] == "succeeded"
        [artifact] = result_artifacts
        assert job["output"] == {"artifact_ids": [artifact["id"]]}
        assert artifact["parent_artifact_id"] == midi_id
        assert artifact["producing_job_id"] == job_id
        assert artifact["metadata"]["model_provider_key"] == "duet"
        assert artifact["metadata"]["confidence"] is None
        assert client.get(artifact["download_url"]).json() == {
            "schema_version": 1,
            "measures": [item.model_dump() for item in measures] if outcome == "measures" else [],
        }
    else:
        assert outcome_result["status"] == job["status"] == "failed"
        assert result_artifacts == []
    assert client.get(midi_download).content == original_bytes
