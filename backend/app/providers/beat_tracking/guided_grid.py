"""Offline decoding with a supplied first downbeat, pulse period and meter."""

import numpy as np


def guided_grid(beat_logits, first_downbeat, period, meter, duration, fps=50):
    """Find a beat path from the anchor using bounded pulse intervals.

    Local beat support is evidence for placement, not a calibrated probability.
    A quadratic penalty favors the supplied period when support is weak.
    """
    anchor = round(first_downbeat * fps)
    pulse = period * fps
    length = min(len(beat_logits), round(duration * fps))
    if not 0 <= anchor < length:
        return np.array([]), np.array([])
    minimum = max(1, round(0.75 * pulse))
    maximum = max(minimum, round(1.30 * pulse))
    support = np.clip(np.asarray(beat_logits[:length]), -4, 4)
    scores = np.full(length, -np.inf)
    previous = np.full(length, -1, dtype=int)
    scores[anchor] = 0
    for frame in range(anchor + minimum, length):
        candidates = np.arange(max(anchor, frame - maximum), frame - minimum + 1)
        deviation = (frame - candidates - pulse) / pulse
        # Use positive evidence only, so the decoder can bridge an unplayed pulse.
        options = scores[candidates] - 26 * deviation**2
        best = int(np.argmax(options))
        if np.isfinite(options[best]):
            scores[frame] = max(0, support[frame]) + options[best]
            previous[frame] = candidates[best]

    # The source can end partway through the last pulse.
    final_frames = np.arange(max(anchor, length - maximum), length)
    frame = int(final_frames[np.argmax(scores[final_frames])])
    if not np.isfinite(scores[frame]):
        return np.array([first_downbeat]), np.array([first_downbeat])
    frames = []
    while frame != -1:
        frames.append(frame)
        frame = int(previous[frame])
    beats = np.asarray(frames[::-1]) / fps
    beats[0] = first_downbeat
    return beats, beats[::meter]
