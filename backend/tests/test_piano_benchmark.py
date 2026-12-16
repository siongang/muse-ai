import pytest

pretty_midi = pytest.importorskip("pretty_midi")
pytest.importorskip("mir_eval")
pytest.importorskip("soundfile")

from scripts.dev.measure_piano_transcription import read_midi, score, score_pedal, sha256


def write_midi(path, note_end, pedal_events):
    midi = pretty_midi.PrettyMIDI()
    piano = pretty_midi.Instrument(0)
    piano.notes.append(pretty_midi.Note(100, 60, 0.25, note_end))
    piano.control_changes.extend(
        pretty_midi.ControlChange(64, value, time) for time, value in pedal_events
    )
    midi.instruments.append(piano)
    midi.write(str(path))
    return read_midi(path)


def test_benchmark_distinguishes_onsets_from_offsets_and_tracks_complete_pedal_intervals(tmp_path):
    reference = write_midi(tmp_path / "reference.mid", 0.5, [(0.2, 64), (0.6, 63)])
    prediction = write_midi(
        tmp_path / "estimate.mid", 0.8, [(0.21, 127), (0.3, 80), (0.62, 0), (0.7, 127)]
    )
    assert score(reference, prediction, None)["f1"] == 1.0
    assert score(reference, prediction, 0.2)["f1"] == 0.0
    assert (reference[2], prediction[2]) == (2, 4)
    assert len(reference[3]) == len(prediction[3]) == 1
    assert score_pedal(reference[3], prediction[3])["f1"] == 1.0


def test_benchmark_handles_absent_pedal_and_hashes_exact_fixture_bytes(tmp_path):
    reference_path = tmp_path / "reference.mid"
    reference = write_midi(reference_path, 0.5, [(0.2, 127), (0.6, 0)])
    prediction = write_midi(tmp_path / "estimate.mid", 0.5, [])
    assert score_pedal(reference[3], prediction[3])["f1"] == 0.0
    assert score_pedal(prediction[3], reference[3]) is None

    fixture = tmp_path / "fixture"
    fixture.write_bytes(b"abc")
    assert sha256(fixture) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
