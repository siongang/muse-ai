"""Capture DuET's score-to-performance alignment inside the isolated process."""
from contextlib import redirect_stdout
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import duet
from duet.readable import pipeline
from duet.midi import read_performance_midi
import numpy as np
import torch


def project_measures(grid, ctx, duration):
    measures = []
    grid_quarters = np.arange(len(grid))
    for index in range(ctx.bars.n):
        start = ctx.bars.start(index)
        if index == 0:
            start += ctx.pickup
        end = ctx.bars.end(index)
        if not 0 <= start < end <= len(grid) - 1:
            continue
        start_seconds, end_seconds = np.interp([float(start), float(end)], grid_quarters, grid)
        if not 0 <= start_seconds < end_seconds <= duration:
            continue
        numerator, denominator = ctx.bars.sig(index)
        measures.append({
            "number": index + (0 if ctx.pickup else 1),
            "start": float(start_seconds),
            "end": float(end_seconds),
            "meter": f"{numerator}/{denominator}",
        })
    return measures


def run(midi_path: Path, model_dir: Path, source_duration: float) -> dict:
    # The released API exports engraving files but does not return the aligned
    # quarter-note grid. Its layout stage sees both that grid and final bar geometry.
    # Observe those inputs without changing the engraving in this one-shot process.
    performance = read_performance_midi(midi_path)
    directions = pipeline.directions
    measures = None

    def capture_directions(plan, inputs, grid, ctx):
        nonlocal measures
        result = directions(plan, inputs, grid, ctx)
        measures = project_measures(grid, ctx, min(source_duration, performance["duration_sec"]))
        return result

    torch.set_num_threads(min(torch.get_num_threads(), 4))
    model = duet.DuET.from_pretrained(model_dir, device="cpu", local_files_only=True)
    pipeline.directions = capture_directions
    try:
        with TemporaryDirectory(prefix=".duet-", dir=Path.cwd()) as scratch:
            report = model.transcribe(midi_path, Path(scratch) / "score", title="Piano performance")
    finally:
        pipeline.directions = directions
    if measures is None:
        raise RuntimeError("Installed DuET does not expose the expected engraving alignment")
    return {
        "package_version": duet.__version__,
        "model_version": report["model_version"],
        "weights_sha256": report["weights_sha256"],
        "measures": measures,
    }


if __name__ == "__main__":
    with redirect_stdout(sys.stderr):
        result = run(Path(sys.argv[1]), Path(sys.argv[2]), float(sys.argv[3]))
    print(json.dumps(result, allow_nan=False))
