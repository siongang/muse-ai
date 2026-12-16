"""Compare a registered piano provider against a paired audio and MIDI excerpt."""
import argparse
import json
from hashlib import file_digest
from math import isfinite
import resource
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import soundfile
from mir_eval.transcription import precision_recall_f1_overlap
from pretty_midi import PrettyMIDI, note_number_to_hz

from app.capabilities.midi import MidiTranscriptionInput
from app.providers.registry import ProviderRegistry, initialize_provider_registry


def read_midi(path: Path):
    midi = PrettyMIDI(str(path))
    notes = [note for track in midi.instruments if not track.is_drum for note in track.notes]
    pedal_intervals = []
    pedal_count = 0
    for track in midi.instruments:
        if track.is_drum:
            continue
        pressed = None
        for event in sorted(track.control_changes, key=lambda event: event.time):
            if event.number != 64:
                continue
            pedal_count += 1
            if event.value >= 64 and pressed is None:
                pressed = event.time
            elif event.value < 64 and pressed is not None:
                if event.time > pressed:
                    pedal_intervals.append((pressed, event.time))
                pressed = None
    intervals = np.array([(note.start, note.end) for note in notes]).reshape((-1, 2))
    pitches = note_number_to_hz(np.array([note.pitch for note in notes]))
    return intervals, pitches, pedal_count, np.array(pedal_intervals).reshape((-1, 2))


def score(reference, prediction, offset_ratio):
    if not len(reference[0]) or not len(prediction[0]):
        return {"precision": 0.0, "recall": 0.0, "f1": 0.0}
    precision, recall, f1, _ = precision_recall_f1_overlap(
        *reference[:2], *prediction[:2], onset_tolerance=0.05,
        offset_ratio=offset_ratio, offset_min_tolerance=0.05,
    )
    return {"precision": round(precision, 3), "recall": round(recall, 3), "f1": round(f1, 3)}


def score_pedal(reference: np.ndarray, prediction: np.ndarray):
    if not len(reference):
        return None
    return score(
        (reference, np.full(len(reference), 440)),
        (prediction, np.full(len(prediction), 440)),
        .2,
    )


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("reference_midi", type=Path)
    parser.add_argument("--provider", required=True)
    parser.add_argument("--minimum-note-ms", type=float, help="Override the provider's minimum note length")
    args = parser.parse_args()
    if args.minimum_note_ms is not None and (
        not isfinite(args.minimum_note_ms) or args.minimum_note_ms <= 0
    ):
        parser.error("--minimum-note-ms must be finite and positive")
    initialize_provider_registry()
    try:
        provider = ProviderRegistry.get("midi_transcription", args.provider)
    except KeyError as exc:
        parser.error(str(exc))
    if not provider.is_available:
        parser.error(f"{args.provider} is not configured in this environment")
    reference = read_midi(args.reference_midi)
    duration = soundfile.info(args.audio).duration
    if duration <= 0:
        parser.error("audio must have positive duration")
    fixture_hashes = {"audio": sha256(args.audio), "reference_midi": sha256(args.reference_midi)}

    with TemporaryDirectory(prefix="piano-benchmark-") as folder:
        runs = {}
        for phase in ("cold", "warm"):
            start = time.monotonic()
            output = provider.run(MidiTranscriptionInput(
                audio_path=args.audio.resolve(),
                output_dir=Path(folder) / phase,
                minimum_note_length_seconds=(
                    args.minimum_note_ms / 1000 if args.minimum_note_ms is not None else None
                ),
            ))
            runs[phase] = time.monotonic() - start

        estimate = read_midi(output.midi_path)
        max_rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        result = {
            "provider": args.provider,
            "reference": args.reference_midi.name,
            "fixture_sha256": fixture_hashes,
            "audio_seconds": round(duration, 3),
            "elapsed_seconds": {phase: round(seconds, 3) for phase, seconds in runs.items()},
            "warm_seconds_per_audio_minute": round(runs["warm"] / duration * 60, 1),
            "peak_process_rss_mib": round(max_rss / (1024 ** (2 if sys.platform == "darwin" else 1)), 1),
            "notes": {"reference": len(reference[0]), "prediction": len(estimate[0])},
            "cc64_events": {"reference": reference[2], "prediction": estimate[2]},
            "pedal_intervals": {"reference": len(reference[3]), "prediction": len(estimate[3])},
            "pedal_interval_score": score_pedal(reference[3], estimate[3]),
            "note_end_semantics": output.note_end_semantics,
            "onset": score(reference, estimate, None),
            "onset_and_offset": score(reference, estimate, .2),
            "model": output.model_metadata.model_dump(),
        }
        print(json.dumps(result))


if __name__ == "__main__":
    main()
