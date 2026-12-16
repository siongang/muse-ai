"""Compare beat trackers on reproducible authored excerpts and optional annotated WAVs."""

import argparse
import hashlib
import json
import platform
import resource
import time
import wave
from pathlib import Path

import numpy as np


SAMPLE_RATE = 22050
TOLERANCE_SECONDS = 0.070
SCENARIOS = ("steady", "swing", "rubato", "compound", "pickup", "sparse")


def authored_excerpt(scenario, variant, bars):
    rng = np.random.default_rng(20261207 + variant)
    period = (0.40, 0.50, 0.58, 0.68)[variant]
    meter = 2 if scenario == "compound" else 4
    beats = 0.9 + np.arange(bars * meter) * period
    if scenario == "rubato":
        beats += 0.32 * np.sin(np.arange(len(beats)) * 0.28)
    if scenario == "pickup":
        beats += 0.5
    downbeats = beats[::meter]
    duration = beats[-1] + period
    audio = np.zeros(round(duration * SAMPLE_RATE), dtype=np.float32)
    attack = np.arange(round(0.12 * SAMPLE_RATE)) / SAMPLE_RATE

    def hit(when, frequency, gain, noise=0.0):
        start = round(when * SAMPLE_RATE)
        length = min(len(audio) - start, len(attack))
        tone = np.sin(2 * np.pi * frequency * attack) + noise * rng.standard_normal(len(attack))
        audio[start:start + length] += (gain * tone * np.exp(-35 * attack))[:length]

    if scenario == "pickup":
        hit(beats[0] - period / 2, 330, 0.25)
    for index, beat in enumerate(beats):
        if scenario != "sparse" or index % 4 in (0, 3):
            hit(beat, 58 if index % meter == 0 else 110, 0.55 if index % meter == 0 else 0.32, 0.18)
            hit(beat, 165 + (index % 7) * 18, 0.19)
        if scenario in ("steady", "swing", "compound") and index < len(beats) - 1:
            subdivisions = {"steady": (0.5,), "swing": (2 / 3,), "compound": (1 / 3, 2 / 3)}
            for fraction in subdivisions[scenario]:
                hit(beat + period * fraction, 340, 0.12, 0.45)
    return audio, SAMPLE_RATE, beats, downbeats, meter


def load_recording(manifest_path, recording):
    path = manifest_path.parent / recording["wav"]
    with wave.open(str(path), "rb") as source:
        channels = source.getnchannels()
        if source.getsampwidth() != 2:
            raise ValueError(f"{path}: expected 16-bit PCM WAV")
        samples = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2")
        audio = samples.reshape(-1, channels).mean(axis=1, dtype=np.float32) / 32768
        rate = source.getframerate()
    return (audio, rate, np.asarray(recording["beats"]), np.asarray(recording["downbeats"]),
            recording.get("pulses_per_bar"))


def matches(reference, estimated):
    """Greedy one-to-one matching for maximum cardinality at a fixed tolerance."""
    pairs = []
    reference_index = estimated_index = 0
    while reference_index < len(reference) and estimated_index < len(estimated):
        error = estimated[estimated_index] - reference[reference_index]
        if abs(error) <= TOLERANCE_SECONDS:
            pairs.append((reference_index, estimated_index))
            reference_index += 1
            estimated_index += 1
        elif error < 0:
            estimated_index += 1
        else:
            reference_index += 1
    return pairs


def score(reference, estimated):
    pairs = matches(reference, estimated)
    errors_ms = np.asarray([1000 * (estimated[j] - reference[i]) for i, j in pairs])
    total = len(reference) + len(estimated)
    return {
        "reference_count": len(reference), "estimated_count": len(estimated),
        "matches": len(pairs), "f1": 2 * len(pairs) / total if total else None,
        "median_signed_ms": float(np.median(errors_ms)) if len(errors_ms) else None,
        "p95_absolute_ms": float(np.percentile(abs(errors_ms), 95)) if len(errors_ms) else None,
    }


def compare_grid(reference_beats, reference_downbeats, estimated_beats, estimated_downbeats, duration):
    result = {
        "beat": score(reference_beats, estimated_beats),
        "downbeat": score(reference_downbeats, estimated_downbeats),
    }
    if len(reference_beats) > 1 and len(estimated_beats) > 1:
        pulse_ratio = float(np.median(np.diff(reference_beats)) / np.median(np.diff(estimated_beats)))
        result["pulse_rate_ratio"] = pulse_ratio
        result["near_half_or_double_rate"] = bool(0.45 <= pulse_ratio <= 0.55 or 1.8 <= pulse_ratio <= 2.2)
    matched_downbeats = {i: j for i, j in matches(reference_downbeats, estimated_downbeats)}
    result["first_downbeat_within_tolerance"] = 0 in matched_downbeats
    result["four_bar_windows"] = max(0, len(reference_downbeats) - 4)
    result["correct_four_bar_windows"] = sum(
        all(matched_downbeats.get(start + step) == matched_downbeats[start] + step for step in range(1, 5))
        for start in range(result["four_bar_windows"]) if start in matched_downbeats
    )
    if duration >= 60:
        result["final_minute_downbeat"] = score(
            reference_downbeats[reference_downbeats >= duration - 60],
            estimated_downbeats[estimated_downbeats >= duration - 60],
        )
    return result


def run_trial(tracker, name, category, fixture, alternate_grids=(), *, guided=False):
    samples, rate, reference_beats, reference_downbeats, meter = fixture
    duration = len(samples) / rate
    guide = None
    if meter and len(reference_beats) >= 2 and len(reference_downbeats):
        period = reference_beats[1] - reference_beats[0]
        guide = (reference_downbeats[0], period, meter)
    started = time.perf_counter()
    estimates = tracker.estimate(samples, rate, guide=guide) if guided else tracker.estimate(samples, rate)
    wall_seconds = time.perf_counter() - started
    if guide is not None:
        estimates["anchored_constant_grid"] = (
            np.arange(reference_beats[0], duration, period),
            np.arange(reference_downbeats[0], duration, period * meter),
        )
    diagnostics = []
    if guided and "beat_this" in estimates:
        from app.providers.beat_tracking.stabilize_grid import stabilize_grid

        raw_beats, raw_downbeats = estimates["beat_this"]
        stable_beats, diagnostics = stabilize_grid(raw_beats, raw_downbeats)
        estimates["beat_this_stabilized"] = stable_beats, raw_downbeats
    results = {}
    for method, (beats, downbeats) in estimates.items():
        results[method] = compare_grid(reference_beats, reference_downbeats, beats, downbeats, duration)
        if guided and guide is not None:
            anchor = guide[0]
            cutoff = anchor + TOLERANCE_SECONDS
            results[method]["after_anchor"] = compare_grid(
                reference_beats[reference_beats > cutoff], reference_downbeats[reference_downbeats > cutoff],
                beats[beats > cutoff], downbeats[downbeats > cutoff], duration,
            )
            results[method]["pre_anchor_beats"] = int(np.sum(beats < anchor - TOLERANCE_SECONDS))
        if alternate_grids:
            results[method]["alternate_grids"] = [
                compare_grid(np.asarray(grid["beats"]), np.asarray(grid["downbeats"]), beats, downbeats, duration)
                for grid in alternate_grids
            ]
    trial = {
        "name": name, "category": category, "duration_seconds": duration,
        "inference_and_decode_seconds": wall_seconds, "methods": results,
    }
    if guided:
        trial["stabilization"] = diagnostics
        trial["estimated_grids"] = {
            method: {"beats": beats.tolist(), "downbeats": downbeats.tolist()}
            for method, (beats, downbeats) in estimates.items()
        }
    return trial


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--manifest", type=Path, help="Additional authorized audio and reference grid metadata")
    parser.add_argument("--piano", action="store_true", help="Run the authored solo-piano comparison")
    parser.add_argument("--dbn", action="store_true", help="Also evaluate the optional madmom decoder")
    args = parser.parse_args()
    if not args.checkpoint.is_file():
        parser.error("--checkpoint must be an existing local checkpoint")

    load_started = time.perf_counter()
    from app.providers.beat_tracking.beat_this_benchmark import BeatThisBenchmark
    tracker = BeatThisBenchmark(args.checkpoint, compare_dbn=args.dbn)
    load_seconds = time.perf_counter() - load_started
    if args.piano:
        from scripts.dev.piano_beat_fixtures import PIANO_SCENARIOS, piano_excerpt

        trials = [
            run_trial(tracker, f"piano-{scenario}-{variant + 1}", f"piano-{scenario}",
                      piano_excerpt(scenario, variant), guided=True)
            for scenario in PIANO_SCENARIOS for variant in range(2)
        ]
    else:
        trials = [
            run_trial(tracker, f"{scenario}-{variant + 1}", scenario, authored_excerpt(scenario, variant, bars=8))
            for scenario in SCENARIOS for variant in range(4)
        ]
        trials.append(run_trial(tracker, "rubato-full", "long", authored_excerpt("rubato", 3, bars=72)))
    if args.manifest:
        for row in json.loads(args.manifest.read_text()):
            trials.append(run_trial(tracker, row["id"], row["category"], load_recording(args.manifest, row),
                                    row.get("alternate_grids", ())))
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    with args.checkpoint.open("rb") as checkpoint_file:
        checkpoint_sha256 = hashlib.file_digest(checkpoint_file, "sha256").hexdigest()
    evidence = {
        "runtime": platform.platform(),
        "checkpoint_sha256": checkpoint_sha256,
        "model_load_seconds": load_seconds,
        "process_peak_rss_bytes": rss if platform.system() == "Darwin" else rss * 1024,
        "tolerance_seconds": TOLERANCE_SECONDS,
        "trials": trials,
    }
    args.output.write_text(json.dumps(evidence, indent=2) + "\n")
    print(f"Wrote {len(trials)} trial results to {args.output}")


if __name__ == "__main__":
    main()
