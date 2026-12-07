from pathlib import Path
import sys
from types import ModuleType
from unittest.mock import Mock

import pytest

from app.capabilities.midi import MidiTranscriptionInput
from app.providers.midi import basic_pitch as adapter


@pytest.mark.parametrize(("requested_tempo", "expected_tempo"), [(None, 120), (90, 90)])
def test_basic_pitch_uses_milliseconds_and_reports_midi_settings(
    tmp_path, monkeypatch, requested_tempo, expected_tempo
):
    checkpoint = Path("saved_models/icassp_2022/nmp.onnx")
    package = ModuleType("basic_pitch")
    package.ICASSP_2022_MODEL_PATH = checkpoint
    inference = ModuleType("basic_pitch.inference")
    midi_data = Mock()
    inference.predict = Mock(return_value=({}, midi_data, [(0.1, 0.5, 60, 0.5, None)]))
    monkeypatch.setitem(sys.modules, package.__name__, package)
    monkeypatch.setitem(sys.modules, inference.__name__, inference)
    installed_version = Mock(return_value="0.4.0")
    monkeypatch.setattr(adapter, "version", installed_version)

    source = tmp_path / "piano.wav"
    output = adapter.BasicPitchProvider().run(MidiTranscriptionInput(
        audio_path=source,
        output_dir=tmp_path,
        minimum_note_length_seconds=0.05,
        midi_tempo=requested_tempo,
    ))

    inference.predict.assert_called_once_with(
        str(source),
        model_or_model_path=checkpoint,
        onset_threshold=0.5,
        frame_threshold=0.3,
        minimum_note_length=50,
        midi_tempo=expected_tempo,
    )
    midi_data.write.assert_called_once_with(str(tmp_path / "piano.mid"))
    assert output.note_events[0].velocity == 64
    assert output.note_events[0].confidence is None
    assert output.confidence is None
    assert output.mean_confidence is None
    installed_version.assert_called_once_with("basic-pitch")
    assert output.model_metadata.model_version == "0.4.0"
    assert output.model_metadata.params_used["checkpoint"] == "icassp_2022/nmp.onnx"
    assert output.model_metadata.params_used["midi_tempo"] == expected_tempo
