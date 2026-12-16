from contextlib import nullcontext
from hashlib import sha256
from importlib.machinery import ModuleSpec
from runpy import run_path
import sys
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock

import pytest

from app.capabilities.midi import MidiTranscriptionInput
from app.core import constants
from app.capabilities import provider_catalog as catalog
from app.providers.midi import transkun as adapter
from app.providers.registry import ProviderRegistry, initialize_provider_registry


def test_registry_reports_optional_transkun_without_loading_runtime(monkeypatch):
    monkeypatch.setattr(ProviderRegistry, "_providers", {})
    find_spec = Mock(return_value=None)
    monkeypatch.setattr(catalog, "find_spec", find_spec)
    initialize_provider_registry()

    find_spec.assert_not_called()
    provider = ProviderRegistry.get("midi_transcription", "transkun_v2")
    assert not provider.is_available
    find_spec.assert_called_once_with("transkun")


@pytest.mark.parametrize("env_value, expected", [(None, "basic_pitch_v2"), ("transkun_v2", "transkun_v2")])
def test_default_midi_provider_reads_environment_at_import(monkeypatch, env_value, expected):
    env_name = "MUSICAI_MIDI_TRANSCRIPTION_PROVIDER"
    if env_value is None:
        monkeypatch.delenv(env_name, raising=False)
    else:
        monkeypatch.setenv(env_name, env_value)

    defaults = run_path(constants.__file__)["DEFAULT_PROVIDERS"]
    monkeypatch.setattr(constants, "DEFAULT_PROVIDERS", defaults)
    monkeypatch.setattr(ProviderRegistry, "_providers", {})
    initialize_provider_registry()

    assert ProviderRegistry.get_default("midi_transcription").provider_key == expected


@pytest.mark.parametrize("missing_module", ["torch", "mir_eval"])
def test_transkun_availability_requires_runtime_and_packaged_weights(tmp_path, monkeypatch, missing_module):
    package = ModuleSpec("transkun", loader=None, is_package=True)
    package.submodule_search_locations = [str(tmp_path)]
    specs = {module: ModuleSpec(module, loader=None) for module in catalog._TRANSKUN_RUNTIME}
    specs["transkun"] = package
    monkeypatch.setattr(catalog, "find_spec", specs.get)

    provider = adapter.TranskunProvider()
    assert not provider.is_available
    pretrained = tmp_path / "pretrained"
    pretrained.mkdir()
    (pretrained / "2.0.conf").touch()
    (pretrained / "2.0.pt").touch()
    assert provider.is_available
    del specs[missing_module]
    assert not provider.is_available


def _stub_module(monkeypatch, name, **attributes):
    module = ModuleType(name)
    vars(module).update(attributes)
    monkeypatch.setitem(sys.modules, name, module)
    return module


def test_transkun_loads_and_hashes_packaged_checkpoint_once_on_cpu(tmp_path, monkeypatch):
    pretrained = tmp_path / "pretrained"
    pretrained.mkdir()
    config_path = pretrained / "2.0.conf"
    config_path.touch()
    checkpoint = b"packaged model bytes"
    (pretrained / "2.0.pt").write_bytes(checkpoint)
    monkeypatch.setattr(adapter, "_CHECKPOINT_SHA256", sha256(checkpoint).hexdigest())
    model = Mock()
    model.to.return_value = model
    model.eval.return_value = model
    create_model = Mock(return_value=model)
    model_config = SimpleNamespace(module=SimpleNamespace(TransKun=create_model), config=object())
    moduleconf = _stub_module(monkeypatch, "moduleconf", parseFromFile=Mock(return_value={"Model": model_config}))
    state = object()

    def load(stream, *, map_location, weights_only):
        assert stream.read() == checkpoint
        assert map_location == "cpu"
        assert weights_only is True
        return {"best_state_dict": state}

    torch = _stub_module(monkeypatch, "torch", load=Mock(side_effect=load))
    monkeypatch.setattr(adapter, "files", Mock(return_value=tmp_path))
    provider = adapter.TranskunProvider()
    assert provider.model == (model, sha256(checkpoint).hexdigest())
    assert provider.model[0] is model
    moduleconf.parseFromFile.assert_called_once_with(str(config_path))
    create_model.assert_called_once_with(conf=model_config.config)
    torch.load.assert_called_once()
    model.load_state_dict.assert_called_once_with(state, strict=True)
    model.to.assert_called_once_with("cpu")
    model.eval.assert_called_once()


@pytest.mark.parametrize("checkpoint", [None, b"corrupt"])
def test_transkun_fails_before_deserializing_missing_or_corrupt_weights(tmp_path, monkeypatch, checkpoint):
    pretrained = tmp_path / "pretrained"
    pretrained.mkdir()
    torch = _stub_module(monkeypatch, "torch", load=Mock())
    _stub_module(monkeypatch, "moduleconf")
    monkeypatch.setattr(adapter, "files", Mock(return_value=tmp_path))
    provider = adapter.TranskunProvider()

    if checkpoint is None:
        with pytest.raises(FileNotFoundError, match="2.0.pt"):
            _ = provider.model
    else:
        (pretrained / "2.0.pt").write_bytes(checkpoint)
        with pytest.raises(ValueError, match="failed SHA-256 verification"):
            _ = provider.model
    torch.load.assert_not_called()


def test_transkun_emits_key_releases_and_cc64_with_model_provenance(tmp_path, monkeypatch):
    audio = object()
    resampled_audio = object()
    tensor = object()
    estimate = object()
    model = SimpleNamespace(fs=44100, transcribe=Mock(return_value=estimate))
    provider = adapter.TranskunProvider()
    monkeypatch.setattr(adapter.TranskunProvider, "model", (model, "checkpoint-hash"))
    installed_version = Mock(return_value="2.0.1")
    monkeypatch.setattr(adapter, "version", installed_version)
    torch = _stub_module(monkeypatch, "torch", inference_mode=nullcontext, from_numpy=Mock(return_value=tensor))
    soxr = _stub_module(monkeypatch, "soxr", resample=Mock(return_value=resampled_audio))

    piano = SimpleNamespace(
        notes=[
            SimpleNamespace(start=0.0, end=0.2, pitch=60, velocity=75),
            SimpleNamespace(start=0.0, end=0.014, pitch=64, velocity=65),
            SimpleNamespace(start=0.0, end=0.2, pitch=67, velocity=0),
        ],
        control_changes=[
            SimpleNamespace(number=64, time=0.1, value=93),
            SimpleNamespace(number=64, time=0.4, value=0),
            SimpleNamespace(number=67, time=0.1, value=80),
        ],
    )
    midi = Mock(instruments=[])
    pretty_midi = _stub_module(monkeypatch, "pretty_midi", PrettyMIDI=Mock(return_value=midi))
    _stub_module(monkeypatch, "transkun")
    data = _stub_module(monkeypatch, "transkun.Data", writeMidi=Mock(return_value=SimpleNamespace(instruments=[piano])))
    io = _stub_module(monkeypatch, "transkun.transcribe", readAudio=Mock(return_value=(48000, audio)))
    inputs = MidiTranscriptionInput(audio_path=tmp_path / "piano.wav", output_dir=tmp_path / "result")

    result = provider.run(inputs)

    io.readAudio.assert_called_once_with(str(inputs.audio_path))
    soxr.resample.assert_called_once_with(audio, 48000, 44100)
    torch.from_numpy.assert_called_once_with(resampled_audio)
    model.transcribe.assert_called_once_with(tensor, discardSecondHalf=False)
    data.writeMidi.assert_called_once_with(estimate)
    pretty_midi.PrettyMIDI.assert_called_once_with(initial_tempo=120, resolution=960)
    midi.write.assert_called_once_with(str(inputs.output_dir / "piano.mid"))
    assert midi.instruments == [piano]
    assert result.note_count == len(piano.notes) == 1
    assert result.note_events[0].end_time == 0.2
    assert result.note_end_semantics == "key_release"
    assert [(event.time, event.value) for event in result.sustain] == [(0.1, 93), (0.4, 0)]
    assert result.confidence is None
    assert result.mean_confidence is None
    installed_version.assert_called_once_with("transkun")
    assert result.model_metadata.model_version == "2.0.1"
    assert result.model_metadata.params_used == {
        "checkpoint": "2.0.pt",
        "checkpoint_sha256": "checkpoint-hash",
        "device": "cpu",
        "minimum_note_length_seconds": 0.015,
        "midi_tempo": 120,
    }


def test_transkun_rejects_custom_thresholds_before_loading_runtime(tmp_path, monkeypatch):
    provider = adapter.TranskunProvider()
    load_model = Mock(side_effect=AssertionError("Model loaded before checking thresholds"))
    monkeypatch.setattr(adapter.TranskunProvider, "model", property(load_model))
    inputs = MidiTranscriptionInput(
        audio_path=tmp_path / "piano.wav",
        output_dir=tmp_path,
        onset_threshold=0.6,
    )
    with pytest.raises(ValueError, match="fixed onset and frame settings"):
        provider.run(inputs)
    load_model.assert_not_called()
