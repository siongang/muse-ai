"""Extract the Beat This fold-0 GuitarSet excerpt selection and reference grids."""

import argparse
import json
from pathlib import Path
import wave
from zipfile import ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio_zip", type=Path)
    parser.add_argument("annotation_zip", type=Path)
    parser.add_argument("folds_file", type=Path)
    parser.add_argument("output_directory", type=Path)
    args = parser.parse_args()
    args.output_directory.mkdir(parents=True, exist_ok=True)
    tracks = sorted(
        piece.removesuffix("_mix")
        for piece, fold in (line.split() for line in args.folds_file.read_text().splitlines())
        if fold == "0"
    )
    # Include each held-out comping recording and the separately performed solo over the same piece.
    tracks += [track.removesuffix("_comp") + "_solo" for track in tracks]
    manifest = []
    with ZipFile(args.audio_zip) as recordings, ZipFile(args.annotation_zip) as annotations:
        audio_entries = {Path(name).name: name for name in recordings.namelist()}
        annotation_entries = {Path(name).name: name for name in annotations.namelist()}
        for track in tracks:
            audio_name = track + "_mic.wav"
            path = args.output_directory / audio_name
            path.write_bytes(recordings.read(audio_entries[audio_name]))
            with wave.open(str(path), "rb") as wav:
                duration = wav.getnframes() / wav.getframerate()
            jams = json.loads(annotations.read(annotation_entries[track + ".jams"]))
            grid = next(anno["data"] for anno in jams["annotations"] if anno["namespace"] == "beat_position")
            events = [event for event in grid if 0 <= event["time"] < duration]
            manifest.append({
                "id": track,
                "category": "guitarset_solo" if track.endswith("_solo") else "guitarset_comping",
                "wav": audio_name,
                "beats": [event["time"] for event in events],
                "downbeats": [event["time"] for event in events if event["value"]["position"] == 1],
                "pulses_per_bar": 4,
            })
    (args.output_directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
