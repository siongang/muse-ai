"""Authored solo-piano phrases for the offline beat benchmark."""

import numpy as np


SAMPLE_RATE = 22050
PIANO_SCENARIOS = ("steady", "rubato", "compound", "pickup", "sparse")


def piano_excerpt(scenario, variant, bars=8):
    """Render damped, slightly inharmonic piano tones over a score-derived grid."""
    period = (0.48, 0.64)[variant]
    meter = 2 if scenario == "compound" else 4
    index = np.arange(bars * meter + 1)
    intervals = np.full(len(index) - 1, period)
    if scenario == "rubato":
        shape = np.arange(len(intervals))
        intervals *= 1 + 0.16 * np.sin(shape * 0.39) + 0.10 * (shape % 4 == 3)
    edges = 0.9 + np.r_[0, np.cumsum(intervals)]
    beats = edges[:-1]
    audio = np.zeros(round(edges[-1] * SAMPLE_RATE), dtype=np.float64)
    rng = np.random.default_rng(20261216 + variant)

    def note(when, pitch, gain, held):
        start = round(when * SAMPLE_RATE)
        count = min(len(audio) - start, round((held + 0.24) * SAMPLE_RATE))
        seconds = np.arange(count) / SAMPLE_RATE
        frequency = 440 * 2 ** ((pitch - 69) / 12)
        tone = np.zeros(count)
        for harmonic, amplitude in enumerate((1, 0.62, 0.34, 0.20, 0.12, 0.07), start=1):
            partial = frequency * harmonic * np.sqrt(1 + 0.00035 * harmonic**2)
            tone += (
                amplitude * np.sin(2 * np.pi * partial * seconds)
                * np.exp(-(2 + 1.5 * harmonic) * seconds)
            )
        envelope = np.minimum(seconds / 0.004, 1) * np.exp(-24 * np.maximum(seconds - held, 0))
        audio[start:start + count] += gain * envelope * tone

    if scenario == "pickup":
        # The reference starts with the first complete bar. Both notes are pre-roll.
        note(beats[0] - period, 67, 0.23, period / 4)
        note(beats[0] - period / 2, 71, 0.27, period / 4)
    progression = ((48, 60, 64, 67), (45, 60, 64, 69), (41, 60, 65, 69), (43, 59, 62, 67))
    for i, beat in enumerate(beats):
        position = i % meter
        bar = i // meter
        bass, *chord = progression[bar % len(progression)]
        if position == 0:
            note(beat, bass, 0.33, intervals[i] * 0.85)
        if scenario == "sparse" and position in (1, 2):
            continue
        pitch = chord[(bar + position + variant) % len(chord)] + 12
        note(beat + rng.uniform(0, 0.018), pitch, 0.27, intervals[i] * 0.63)
        subdivisions = (1 / 3, 2 / 3) if scenario == "compound" else (0.5,)
        if scenario == "sparse":
            subdivisions = ()
        for order, fraction in enumerate(subdivisions):
            note(beat + intervals[i] * fraction, chord[(order + position) % len(chord)],
                 0.15 + 0.05 * variant, intervals[i] / 4)
    return (audio / np.max(np.abs(audio)) * 0.85).astype(np.float32), SAMPLE_RATE, beats, beats[::meter], meter
