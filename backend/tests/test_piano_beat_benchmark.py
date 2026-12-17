import numpy as np

from backend.app.providers.beat_tracking.guided_grid import guided_grid
from backend.app.providers.beat_tracking.stabilize_grid import stabilize_grid
from backend.scripts.dev.piano_beat_fixtures import piano_excerpt


def test_compound_fixture_marks_two_pulses_per_bar():
    audio, rate, beats, downbeats, meter = piano_excerpt("compound", 1)
    assert meter == 2
    np.testing.assert_array_equal(downbeats, beats[::2])
    assert len(beats) == 16
    assert np.max(np.abs(audio)) < 1
    assert len(audio) / rate > beats[-1]


def test_guided_grid_keeps_anchor_and_recovers_a_missing_activation():
    logits = np.full(151, -6.0)
    logits[[50, 100, 125]] = 5
    beats, downbeats = guided_grid(logits, 0.5, 0.5, 2, 3.01)
    np.testing.assert_allclose(beats, [0.5, 1.0, 1.5, 2.0, 2.5])
    np.testing.assert_allclose(downbeats, [0.5, 1.5, 2.5])


def test_local_burst_repair_preserves_real_pulses_and_downbeats():
    reference = np.arange(0, 7, 0.5)
    extras = [2.10, 2.20, 2.30, 2.40, 2.60, 2.70, 2.80, 2.90]
    raw = np.sort(np.r_[reference, extras])
    retained, diagnostics = stabilize_grid(raw, reference[::4])
    np.testing.assert_array_equal(retained, reference)
    assert diagnostics == [{
        "start_seconds": 2.0, "end_seconds": 3.0, "removed_beats": 8, "reason": "removed_extras",
    }]
    assert len(raw) == len(reference) + 8


def test_conflicting_downbeat_keeps_the_full_burst_for_review():
    raw = np.sort(np.r_[np.arange(0, 6, 0.5), 2.25])
    retained, diagnostics = stabilize_grid(raw, [0, 2.25, 4])
    np.testing.assert_array_equal(retained, raw)
    assert diagnostics[0]["reason"] == "downbeat_conflict"


def test_fast_steady_grid_and_gradual_rubato_are_unchanged():
    fast = np.arange(0, 6, 0.2)
    rubato = np.r_[0, np.cumsum(0.5 + 0.12 * np.sin(np.arange(30) * 0.25))]
    for raw in (fast, rubato):
        retained, diagnostics = stabilize_grid(raw, raw[::4])
        np.testing.assert_array_equal(retained, raw)
        assert diagnostics == []


def test_real_tempo_change_is_kept_for_review():
    raw = np.r_[np.arange(0, 3, 0.5), np.arange(3, 6, 0.2)]
    retained, diagnostics = stabilize_grid(raw, raw[::4])
    np.testing.assert_array_equal(retained, raw)
    assert diagnostics[0]["reason"] == "context_disagrees"


def test_timestamp_recovery_sanitizes_input_and_does_not_inject_accents():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    result = recover_timestamp_grid({
        "beats": [2.0, float("nan"), 0.5, 0.5, 1, -1, 3, True, float("inf")],
        "downbeats": [0.52, 0.53, 1.4],
        "duration": 3,
    })
    assert result["discarded_beat_entries"] == 6
    assert result["raw"]["beats"] == [0.5, 1.0, 2.0]
    assert result["recovered"] == {"beats": [0.5, 1.0, 2.0], "downbeats": [0.5]}
    assert result["unmatched_downbeats"] == [1.4]
    assert result["click_metrics"]["lab"]["click_count"] == 5
    assert result["click_metrics"]["recovered"]["click_count"] == 3


def test_timestamp_recovery_protects_beat_near_offbeat_accent():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    beats = np.sort(np.r_[np.arange(0, 6, 0.5), 2.25]).tolist()
    result = recover_timestamp_grid({"beats": beats, "downbeats": [2.28], "duration": 6})
    assert result["recovered"] == {"beats": beats, "downbeats": [2.25]}
    assert result["stabilization"][0]["reason"] == "downbeat_conflict"


def test_corroboration_resolves_close_pairs_and_preserves_raw_timing():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    guide = np.arange(0.4, 4.8, 0.4).round(5)
    reference = [0.4, 0.81, 1.19, 1.49, 2.05, 2.43, 2.78, 3.21, 3.61, 3.98, 4.4]
    raw = sorted(reference + [2.13, 2.87])
    result = recover_timestamp_grid(
        {"beats": raw, "downbeats": [0.4, 2.45, 3.98], "duration": 5},
        companion={"beats": guide.tolist()},
    )
    assert result["recovered"]["beats"] == reference
    assert result["recovered"]["downbeats"] == [0.4, 2.43, 3.98]
    assert sum(span["removed_beats"] for span in result["companion_stabilization"]) == 2

    protected = recover_timestamp_grid(
        {"beats": raw, "downbeats": [2.15], "duration": 5},
        companion={"beats": guide.tolist()},
    )
    assert 2.13 in protected["recovered"]["beats"]
    assert protected["companion_stabilization"][0]["reason"] == "downbeat_conflict"


def test_companion_grid_leaves_sustained_fast_tempo_and_rubato_intact():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    guide = {"beats": np.arange(0, 6, 0.4).tolist()}
    fast = np.arange(0, 6, 0.2).tolist()
    change = np.r_[np.arange(0, 3, 0.4), np.arange(3.2, 5.9, 0.2)].tolist()
    rubato = np.r_[0, np.cumsum(0.4 + 0.09 * np.sin(np.arange(12) * 0.4))].tolist()
    for beats in (fast, change, rubato):
        result = recover_timestamp_grid(
            {"beats": beats, "downbeats": [], "duration": 6}, companion=guide
        )
        assert result["recovered"]["beats"] == beats


def test_consensus_removes_clustered_peaks_and_reviewed_duplicate_accent():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    pulse = [round(i * 0.4, 2) for i in range(22)]
    extras = [3.22, 3.31, 3.57, 3.68, 3.77, 4.06]
    accent_anchors = [2.4, 3.2, 4.8]
    guide = {"beats": pulse, "downbeats": accent_anchors}
    raw = {"duration": 9, "beats": sorted(pulse + extras), "downbeats": [2.4, 3.2, 3.57, 4.8]}
    result = recover_timestamp_grid(raw, companion=guide, consensus=True)
    assert result["raw"]["beats"] == raw["beats"]
    assert result["raw"]["downbeats"] == raw["downbeats"]
    assert result["recovered"] == guide
    assert result["consensus"]["reviews"][0]["removed_downbeats"] == [3.57]
    assert result["click_metrics"]["recovered"]["windows_with_five_or_more_clicks"] == 0
    assert result["consensus"]["baseline_recovered"] == recover_timestamp_grid(
        raw, companion=guide
    )["recovered"]

    no_accent_evidence = recover_timestamp_grid(raw, companion={"beats": pulse}, consensus=True)
    assert 3.57 in no_accent_evidence["recovered"]["downbeats"]


def test_consensus_abstains_on_fast_and_varied_subdivision_passages():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    pulse = [round(i * 0.4, 2) for i in range(23)]
    for subdivisions in (
        [i * 0.2 for i in range(13, 26, 2)],
        [2.6, 2.8 + 0.4 / 3, 2.8 + 0.8 / 3, 3.4, 3.6 + 0.4 / 3, 3.6 + 0.8 / 3, 4.2],
    ):
        raw_beats = sorted(set(pulse + subdivisions))
        result = recover_timestamp_grid(
            {"duration": 10, "beats": raw_beats, "downbeats": []},
            companion={"beats": pulse},
            consensus=True,
        )
        assert result["recovered"]["beats"] == raw_beats


def test_consensus_preserves_competing_peaks_and_cannot_fill_missing_pulse():
    from backend.scripts.dev.recover_beat_grid import recover_timestamp_grid

    pulse = [round(i * 0.4, 2) for i in range(22)]
    raw_beats = sorted([beat for beat in pulse if not 3.19 < beat < 3.61]
                       + [3.16, 3.24, 3.28, 3.38, 3.82])
    result = recover_timestamp_grid(
        {"duration": 9, "beats": raw_beats, "downbeats": []},
        companion={"beats": pulse},
        consensus=True,
    )
    recovered = result["recovered"]["beats"]
    assert {3.16, 3.24, 3.38} <= set(recovered) <= set(raw_beats)
    reasons = {
        entry["reason"] for span in result["consensus"]["reviews"]
        for entry in span["retained_uncertain"]
    }
    assert {"competing_peaks", "missing_pulse"} <= reasons
