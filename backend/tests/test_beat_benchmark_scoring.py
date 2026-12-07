import numpy as np

from backend.scripts.dev.benchmark_beat_tracking import compare_grid, score


def test_duplicate_estimate_cannot_match_a_reference_twice():
    result = score(np.array([0.5, 1.0]), np.array([0.50, 0.51, 1.11]))
    assert result["matches"] == 1
    assert result["f1"] == 0.4


def test_extra_internal_downbeat_breaks_a_four_bar_window():
    reference = np.arange(0.0, 10.0, 2.0)
    result = compare_grid(reference, reference, reference, np.array([0, 2, 3, 4, 6, 8]), 9.0)
    assert result["first_downbeat_within_tolerance"]
    assert result["four_bar_windows"] == 1
    assert result["correct_four_bar_windows"] == 0
