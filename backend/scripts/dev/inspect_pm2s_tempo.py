"""Inspect the beat and tempo heads of PM2S from an existing performance MIDI."""

import argparse
import json
from pathlib import Path

from app.providers.beat_tracking.pm2s_tempo import analyze_midi


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("midi", type=Path)
    parser.add_argument("--checkpoint", type=Path, required=True, help="Local PM2S state dict")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.output.resolve() in {args.midi.resolve(), args.checkpoint.resolve()}:
            raise ValueError("Output path must differ from the MIDI and checkpoint paths")
        result = analyze_midi(args.midi, args.checkpoint)
        args.output.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    except (ImportError, OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
