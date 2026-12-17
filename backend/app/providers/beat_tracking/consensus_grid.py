"""Review clustered detector peaks against a locally anchored companion decode."""

from bisect import bisect_left, bisect_right
from statistics import median


def _dense_spans(beats):
    spans = []
    for start, beat in enumerate(beats):
        end = bisect_right(beats, beat + 1) - 1
        if end - start < 4:
            continue
        if spans and start <= spans[-1][1]:
            spans[-1] = (spans[-1][0], end)
        else:
            spans.append((start, end))
    return spans


def _distance(times, time):
    index = bisect_left(times, time)
    return min((abs(other - time) for other in times[max(0, index - 1):index + 1]),
               default=float("inf"))


def _shared_accents(accents, companion_accents, beat):
    """Require compatible accent anchors in both directions before removing an accent."""
    return all(any(
        0 < direction * (accent - beat) <= 3
        and _distance(companion_accents, accent) <= 0.10
        for accent in accents
    ) for direction in (-1, 1))


def _subdivided(left, extras, right):
    spacing = (right - left) / (len(extras) + 1)
    return bool(extras) and all(
        abs(beat - (left + slot * spacing)) <= 0.20 * spacing
        for slot, beat in enumerate(extras, 1)
    )


def _steady_fast_beats(beats):
    protected = set()
    for start in range(len(beats) - 5):
        run = beats[start:start + 6]
        gaps = [right - left for left, right in zip(run, run[1:])]
        pace = median(gaps)
        if pace <= 0.25 and all(abs(gap - pace) <= 0.18 * pace for gap in gaps):
            protected.update(run)
    return protected


def review_consensus(beats, accents, companion, companion_accents):
    """Delete only raw detections, preserving uncertain pulses and accent conflicts."""
    removed = set()
    decisions = []
    steady_fast = _steady_fast_beats(beats)
    for start, end in _dense_spans(beats):
        first, last = beats[start], beats[end]
        review = {"start_seconds": first, "end_seconds": last, "removed_times": [],
                  "removed_downbeats": [], "retained_uncertain": []}
        decisions.append(review)
        # Include the nearest boundary pulses and up to three possible anchors on each side.
        left = bisect_right(companion, first)
        right = bisect_left(companion, last)
        context = companion[max(0, left - 3):right + 3]
        before = companion[max(0, left - 3):left]
        after = companion[right:right + 3]
        if not before or not after:
            review["reason"] = "insufficient_anchors"
            continue
        intervals = [b - a for a, b in zip(context, context[1:])]
        if not intervals:
            review["reason"] = "insufficient_anchors"
            continue
        period = median(intervals)
        anchor_tolerance = min(0.11, 0.27 * period)
        if (any(not 0.65 * period <= gap <= 1.4 * period for gap in intervals)
                or any(sum(_distance(beats, pulse) <= anchor_tolerance for pulse in side) < 2
                       for side in (before, after))):
            review["reason"] = "context_disagrees"
            continue

        # Disjoint cells prevent two companion pulses from claiming the same raw beat.
        buckets = [[] for pulse in context]
        midpoints = [(a + b) / 2 for a, b in zip(context, context[1:])]
        for beat in beats[bisect_left(beats, context[0] - anchor_tolerance):
                          bisect_right(beats, context[-1] + anchor_tolerance)]:
            buckets[bisect_right(midpoints, beat)].append(beat)
        ranked = [sorted(bucket, key=lambda beat: abs(beat - pulse))
                  for bucket, pulse in zip(buckets, context)]
        selected = [bucket[0] if bucket and abs(bucket[0] - pulse) <= 0.47 * period else None
                    for bucket, pulse in zip(ranked, context)]
        extras_by_gap = []
        for a, b in zip(selected, selected[1:]):
            extras_by_gap.append(beats[bisect_right(beats, a):bisect_left(beats, b)]
                                 if a is not None and b is not None else [])
        subdivided = [a is not None and b is not None and _subdivided(a, extras, b)
                      for a, b, extras in zip(selected, selected[1:], extras_by_gap)]
        review["reason"] = "reviewed"
        for i, (pulse, best, bucket) in enumerate(zip(context, selected, ranked)):
            if not bucket:
                continue
            tied = len(bucket) > 1 and abs(bucket[1] - pulse) - abs(bucket[0] - pulse) < 0.015
            for beat in bucket:
                if not first <= beat <= last or beat == best:
                    continue
                gap = i - int(best is None or beat < best)
                reason = None
                if beat in steady_fast:
                    reason = "steady_fast_pulse"
                elif tied:
                    reason = "competing_peaks"
                elif best is None or not 0 <= gap < len(extras_by_gap) or beat not in extras_by_gap[gap]:
                    reason = "missing_pulse"
                elif subdivided[gap] and (
                    (gap > 0 and subdivided[gap - 1]) or
                    (gap + 1 < len(subdivided) and subdivided[gap + 1])
                ):
                    reason = "coherent_subdivision"
                elif beat in accents and (
                    _distance(companion_accents, beat) <= 0.10
                    or not _shared_accents(accents, companion_accents, beat)
                ):
                    reason = "downbeat_conflict"
                if reason:
                    review["retained_uncertain"].append({"time_seconds": beat, "reason": reason})
                    continue
                removed.add(beat)
                review["removed_times"].append(beat)
                if beat in accents:
                    review["removed_downbeats"].append(beat)
        review["removed_times"].sort()
        review["removed_downbeats"].sort()
        review["retained_uncertain"].sort(key=lambda item: item["time_seconds"])
    return [beat for beat in beats if beat not in removed], decisions
