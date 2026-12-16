"""Conservatively remove unsupported bursts from an offline beat estimate."""

import numpy as np


def stabilize_grid(beats, downbeats):
    """Return retained beats and diagnostics for locally abnormal short intervals.

    Require three regular intervals on each side and a compatible pulse phase
    across the burst. Preserve both boundary beats and every decoded downbeat.
    A warning identifies cases where the surrounding pulse cannot justify edits.
    """
    beats = np.asarray(beats)
    intervals = np.diff(beats)
    keep = np.ones(len(beats), dtype=bool)
    diagnostics = []
    start = 3
    while start < len(intervals):
        left = intervals[start - 3:start]
        period = np.median(left)
        if intervals[start] >= 0.65 * period:
            start += 1
            continue

        end = start + 1
        while end < len(intervals) and intervals[end] < 0.65 * period:
            end += 1
        right = intervals[end:end + 3]
        reason = "context_disagrees"
        removed = 0
        left_regular = np.all(np.abs(left / period - 1) <= 0.18)
        right_regular = len(right) == 3 and np.all(np.abs(right / period - 1) <= 0.18)
        if left_regular and right_regular:
            span = beats[end] - beats[start]
            pulses = round(span / period)
            reason = "phase_disagrees"
            if pulses >= 1 and abs(span / period - pulses) <= 0.20:
                interior = beats[start + 1:end]
                expected = np.linspace(beats[start], beats[end], pulses + 1)[1:-1]
                selected = np.zeros(len(interior), dtype=bool)
                if len(expected) and len(interior):
                    nearest = np.argmin(np.abs(interior[:, None] - expected), axis=0)
                    selected[nearest] = True
                    supported = selected.sum() == len(expected) and np.all(
                        np.abs(interior[nearest] - expected) <= 0.18 * period
                    )
                else:
                    supported = not len(expected)
                reason = "missing_pulse"
                if supported:
                    reason = "downbeat_conflict"
                    if not np.any(np.isin(interior[~selected], downbeats)):
                        keep[start + 1:end] = selected
                        removed = int((~selected).sum())
                        reason = "removed_extras"
        diagnostics.append({
            "start_seconds": float(beats[start]),
            "end_seconds": float(beats[end]),
            "removed_beats": removed,
            "reason": reason,
        })
        start = end + 3
    return beats[keep], diagnostics
