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


def corroborate_close_pairs(beats, downbeats, companion_beats):
    """Use a companion grid to resolve close pairs with matching surrounding pulses."""
    keep = np.ones(len(beats), dtype=bool)
    diagnostics = []
    raw = np.asarray(beats)
    companion = np.asarray(companion_beats)
    for index in np.flatnonzero(np.diff(raw) <= 0.125):
        pair = raw[index:index + 2]
        if (index > 0 and pair[0] - raw[index - 1] <= 0.125
                or index + 2 < len(raw) and raw[index + 2] - pair[1] <= 0.125):
            continue
        if len(companion) < 5:
            break
        closest = int(np.argmin(np.abs(companion - np.mean(pair))))
        if closest < 2 or closest + 2 >= len(companion):
            continue
        context = companion[closest - 2:closest + 3]
        intervals = np.diff(context)
        period = np.median(intervals)
        if np.any(np.abs(intervals - period) > 0.20 * period):
            continue
        distances = np.abs(pair - companion[closest])
        if max(distances) > 0.48 * period or np.diff(pair)[0] > 0.33 * period:
            continue
        nearby = np.r_[raw[:index], raw[index + 2:]]
        surrounding = np.r_[context[:2], context[-2:]]
        if any(np.min(np.abs(nearby - pulse), initial=np.inf) > 0.28 * period for pulse in surrounding):
            continue

        preferred = int(np.argmin(distances))
        reason = "companion_tie"
        removed = 0
        if abs(distances[0] - distances[1]) >= 0.015:
            extra_index = index + 1 - preferred
            reason = "downbeat_conflict"
            if raw[extra_index] not in downbeats:
                keep[extra_index] = False
                removed = 1
                reason = "companion_removed_extra"
        diagnostics.append({
            "start_seconds": float(pair[0]),
            "end_seconds": float(pair[1]),
            "removed_beats": removed,
            "reason": reason,
        })
    return raw[keep], diagnostics
