"""Evaluate and recover a saved {beats, downbeats, duration} timestamp grid."""

import argparse
from bisect import bisect_left, bisect_right
import json
import math
from pathlib import Path

from app.providers.beat_tracking.consensus_grid import review_consensus
from app.providers.beat_tracking.stabilize_grid import corroborate_close_pairs, stabilize_grid


ACCENT_TOLERANCE = 0.070


def finite_number(value):
    if type(value) not in (int, float):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def clean_times(values, duration):
    if not isinstance(values, list):
        raise ValueError("beats and downbeats must be arrays")
    return sorted({float(t) for t in values if finite_number(t) and 0 <= t < duration})


def click_metrics(times):
    counts = [bisect_right(times, start + 1) - i for i, start in enumerate(times)]
    return {
        "click_count": len(times),
        "peak_clicks_in_one_second": max(counts, default=0),
        "windows_with_five_or_more_clicks": sum(count >= 5 for count in counts),
    }


def recover_timestamp_grid(grid, *, companion=None, consensus=False):
    """Return the sanitized raw grid, recovered click grid, and diagnostics in source seconds."""
    duration = grid.get("duration")
    if not finite_number(duration) or duration <= 0:
        raise ValueError("duration must be finite and positive")
    beats = clean_times(grid.get("beats"), duration)
    downbeats = clean_times(grid.get("downbeats"), duration)
    accents = set()
    unmatched = []
    for downbeat in downbeats:
        index = bisect_left(beats, downbeat)
        neighbors = beats[max(0, index - 1):index + 1]
        if neighbors:
            nearest = min(neighbors, key=lambda beat: abs(beat - downbeat))
            if abs(nearest - downbeat) <= ACCENT_TOLERANCE:
                accents.add(nearest)
                continue
        unmatched.append(downbeat)

    if consensus and companion is None:
        raise ValueError("consensus requires a companion grid")

    recovered, spans = stabilize_grid(beats, sorted(accents))
    corroboration = []
    if companion is not None:
        corroborating_beats = clean_times(companion.get("beats"), duration)
        recovered, corroboration = corroborate_close_pairs(recovered, accents, corroborating_beats)
    lab_clicks = sorted(downbeats + [
        beat for beat in beats
        if not any(abs(beat - downbeat) <= ACCENT_TOLERANCE for downbeat in downbeats)
    ])
    report = {
        "duration": duration,
        "raw": {"beats": beats, "downbeats": downbeats},
        "recovered": {"beats": recovered.tolist(), "downbeats": sorted(accents)},
        "unmatched_downbeats": unmatched,
        "stabilization": spans,
        "companion_stabilization": corroboration,
        "discarded_beat_entries": len(grid["beats"]) - len(beats),
        "discarded_downbeat_entries": len(grid["downbeats"]) - len(downbeats),
        "click_metrics": {
            "lab": click_metrics(lab_clicks),
            "beat_only": click_metrics(beats),
            "recovered": click_metrics(recovered.tolist()),
        },
    }

    if consensus:
        companion_accents = clean_times(companion.get("downbeats", []), duration)
        corrected, reviews = review_consensus(beats, accents, corroborating_beats, companion_accents)
        report["consensus"] = {
            "reviews": reviews,
            "baseline_recovered": report["recovered"],
        }
        report["recovered"] = {"beats": corrected, "downbeats": sorted(accents.intersection(corrected))}
        report["click_metrics"]["baseline_recovered"] = report["click_metrics"]["recovered"]
        report["click_metrics"]["recovered"] = click_metrics(corrected)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--companion", type=Path, help="Optional companion decoder grid for the same audio")
    parser.add_argument("--consensus", action="store_true", help="Review clustered peaks with the companion grid")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        data = json.loads(args.input.read_text())
        if not isinstance(data, dict):
            raise ValueError("input must be a timestamp grid object")
        companion = json.loads(args.companion.read_text()) if args.companion else None
        if args.companion and not isinstance(companion, dict):
            raise ValueError("companion must be a timestamp grid object")
        report = recover_timestamp_grid(data, companion=companion, consensus=args.consensus)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
