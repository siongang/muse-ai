"""Validate MIDI input and prepare a versioned measure map for publication."""
from math import isfinite
from pathlib import Path

from mido import MidiFile

from app.artifacts.schemas import ArtifactMetadata, ArtifactType
from app.capabilities.bar_timing import BarTimingInput, BarTimingOutput
from app.jobs.outputs import OutputFile


def handle_bar_timing(provider, midi_path: Path, output_dir: Path, source_duration: float) -> list[OutputFile]:
    try:
        midi = MidiFile(midi_path)
        if midi.type == 2 or midi.ticks_per_beat <= 0 or not midi.tracks:
            raise ValueError("Missing synchronous timing")
        duration = midi.length
    except (EOFError, KeyError, OSError, ValueError) as exc:
        raise ValueError("Bar timing requires a readable synchronous MIDI file") from exc

    # The audio-backed player also uses the duration recorded on generated MIDI.
    if source_duration > 0:
        duration = min(duration, source_duration)
    output = BarTimingOutput.model_validate(
        provider.run(BarTimingInput(
            midi_path=midi_path, output_dir=output_dir, duration_seconds=duration,
        )).model_dump(),
    )
    payload = output.bar_map
    if any(measure.end > duration for measure in payload.measures):
        raise ValueError("Bar timing results must fit within the source performance")
    model = output.model_metadata
    if not isfinite(model.processing_time_seconds) or model.processing_time_seconds < 0:
        raise ValueError("Processing time must be finite and nonnegative")
    path = output_dir / "bars.json"
    with path.open("x", encoding="utf-8") as file:
        file.write(payload.model_dump_json())
    metadata = ArtifactMetadata(
        confidence=output.confidence,
        model_provider_key=model.provider_key,
        model_name=model.model_name,
        model_version=model.model_version,
        model_params=model.params_used,
        processing_time_seconds=model.processing_time_seconds,
        duration_seconds=duration,
        extra={"format": "json", "schema_version": payload.schema_version, "measure_count": len(payload.measures)},
    )
    return [OutputFile(ArtifactType.BAR_MAP, path, metadata)]
