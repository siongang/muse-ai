"""Read PM2S's beat and inter-beat-interval heads for a local MIDI experiment."""

from bisect import bisect_left
from hashlib import file_digest
from pathlib import Path

import numpy as np


MODE_RADIUS_BINS = 2
ACCENT_TOLERANCE_SECONDS = 0.070


def summarize_tempo(onsets, ibi_log_probs, resolution):
    """Reduce the [bins, notes] log posterior to one interval per distinct onset.

    The PM2S reader supplies notes sorted by onset, keeping simultaneous
    columns contiguous for reduceat. PM2S trains bin k on intervals
    rounded to k * resolution and ignores bin 0.
    Average the probability distributions of notes with the same onset, then
    choose the positive-bin window with the most mass. Its weighted median
    avoids averaging between competing pulse rates. The window mass is a
    concentration statistic on the original distribution, without conditioning
    on positive bins. It is uncalibrated and measures no beat phase or accuracy.
    """
    times, starts, counts = np.unique(onsets, return_index=True, return_counts=True)
    probabilities = np.exp(ibi_log_probs[1:, :])
    means = np.add.reduceat(probabilities, starts, axis=1) / counts
    tempo = []
    for time, distribution, count in zip(times, means.T, counts, strict=True):
        window_masses = np.convolve(distribution, np.ones(2 * MODE_RADIUS_BINS + 1), mode="same")
        center = int(window_masses.argmax())
        strength = float(window_masses[center])
        if strength <= 0:
            continue
        left = max(0, center - MODE_RADIUS_BINS)
        right = center + MODE_RADIUS_BINS + 1
        median = int(np.searchsorted(np.cumsum(distribution[left:right]), strength / 2))
        tempo.append({
            "time": float(time),
            "interval": (left + median + 1) * resolution,
            "signal_strength": min(1.0, strength),
            "note_count": int(count),
        })
    return tempo


def align_accents(beats, downbeats):
    """Match raw PM2S downbeats to existing beats without adding click times."""
    matched = set()
    unmatched = []
    for downbeat in downbeats:
        index = bisect_left(beats, downbeat)
        neighbors = beats[max(0, index - 1):index + 1]
        if neighbors:
            nearest = min(neighbors, key=lambda beat: abs(beat - downbeat))
            if abs(nearest - downbeat) <= ACCENT_TOLERANCE_SECONDS:
                matched.add(nearest)
                continue
        unmatched.append(downbeat)
    return sorted(matched), unmatched


def analyze_midi(midi_path: Path, checkpoint: Path) -> dict:
    """Infer on a supplied performance MIDI using a local PM2S state dict."""
    if not midi_path.is_file():
        raise FileNotFoundError(f"MIDI file not found: {midi_path}")
    if not checkpoint.is_file():
        raise FileNotFoundError(f"PM2S checkpoint not found: {checkpoint}")

    import pm2s
    import torch
    from pm2s.constants import ibiVocab, resolution
    from pm2s.features.beat import RNNJointBeatProcessor
    from pm2s.io.midi_read import read_note_sequence
    from pm2s.models.beat import RNNJointBeatModel

    try:
        notes = read_note_sequence(str(midi_path))
    except IndexError as exc:
        # Upstream indexes the empty array as if it had the four note columns.
        raise ValueError("PM2S requires at least two performance notes") from exc
    if len(notes) < 2:
        raise ValueError("PM2S requires at least two performance notes")

    model = RNNJointBeatModel().eval()
    with checkpoint.open("rb") as state_dict:
        digest = file_digest(state_dict, "sha256").hexdigest()
        state_dict.seek(0)
        model.load_state_dict(torch.load(state_dict, map_location="cpu", weights_only=True))
    with torch.inference_mode():
        features = torch.as_tensor(notes).unsqueeze(0)
        beat_probs, downbeat_probs, ibi_log_probs = model(features)

    onsets = notes[:, 1]
    ibi_log_probs = ibi_log_probs.squeeze(0).numpy()
    if ibi_log_probs.shape != (ibiVocab, len(notes)):
        raise ValueError("Unexpected PM2S interval head shape")
    # Run the two standard PPS stages explicitly. The DP stage indexes two
    # candidates after dropping the last one, so sparse grids skip that stage.
    beats, raw_downbeats = RNNJointBeatProcessor.pps(
        beat_probs.squeeze(0).numpy(), downbeat_probs.squeeze(0).numpy(), onsets, method=None,
    )
    dp_applied = len(beats) >= 3
    if dp_applied:
        beats = RNNJointBeatProcessor.beat_complement_dp(beats)
    beats = beats.tolist()
    raw_downbeats = raw_downbeats.tolist()
    downbeats, unmatched = align_accents(beats, raw_downbeats)
    return {
        "beats": beats,
        "downbeats": downbeats,
        "raw_downbeats": raw_downbeats,
        "unmatched_downbeats": unmatched,
        "tempo": summarize_tempo(onsets, ibi_log_probs, resolution),
        "midi_note_end": float(np.max(onsets + notes[:, 2])),
        "note_count": len(notes),
        "model": {
            "name": "RNNJointBeatModel",
            "pm2s_version": pm2s.__version__,
            "checkpoint_sha256": digest,
            "ibi_resolution_seconds": resolution,
            "ibi_mode_radius_bins": MODE_RADIUS_BINS,
            "accent_tolerance_seconds": ACCENT_TOLERANCE_SECONDS,
            "dp_applied": dp_applied,
        },
    }
