import numpy as np
import pytest

from app.providers.beat_tracking.pm2s_tempo import align_accents, summarize_tempo


def test_tempo_merges_simultaneous_notes_without_averaging_between_modes():
    probs = np.zeros((401, 3))
    probs[[0, 30, 31, 60], 0] = [0.1, 0.2, 0.2, 0.5]
    probs[[0, 30, 31, 60], 1] = [0.1, 0.3, 0.3, 0.3]
    probs[[0, 60], 2] = [0.3, 0.7]

    with np.errstate(divide="ignore"):
        tempo = summarize_tempo(np.array([1.0, 1.0, 1.1]), np.log(probs), 0.01)

    assert [sample["time"] for sample in tempo] == [1.0, 1.1]
    assert [sample["note_count"] for sample in tempo] == [2, 1]
    assert tempo[0]["interval"] in (0.30, 0.31)
    assert tempo[0]["signal_strength"] == pytest.approx(0.5)
    assert tempo[1]["interval"] == pytest.approx(0.60)
    assert tempo[1]["signal_strength"] == pytest.approx(0.7)


def test_tempo_does_not_emit_an_interval_for_the_ignored_class():
    log_probs = np.full((401, 1), -np.inf)
    log_probs[0] = 0
    assert summarize_tempo(np.array([1.0]), log_probs, 0.01) == []


def test_accents_use_only_existing_beats_and_keep_unmatched_observations():
    matched, unmatched = align_accents([0.0, 0.5, 1.0], [0.05, 0.44, 0.51, 0.91, 2.0])
    assert matched == [0.0, 0.5]
    assert unmatched == [0.91, 2.0]
