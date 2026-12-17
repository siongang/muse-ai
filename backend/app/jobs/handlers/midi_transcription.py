"""
MIDI transcription job handler.

Orchestrates: input artifact → BasicPitchProvider (or any registered provider) → output artifacts.
Does NOT import basic_pitch directly. Uses the provider passed in from the dispatcher.
"""
from io import BytesIO
from pathlib import Path

from mido import MidiFile

from app.artifacts.schemas import ArtifactType, ArtifactMetadata
from app.capabilities.midi import (
    IdentifiedNote, MidiTranscriptionInput, MidiTranscriptionOutput, PerformanceNotes,
)
from app.jobs.outputs import OutputFile


def handle_midi_transcription(
    provider, audio_path: Path, output_dir: Path, params: dict, source_duration: float,
) -> list[OutputFile]:
    provider_input = MidiTranscriptionInput(
        audio_path=audio_path,
        output_dir=output_dir,
        onset_threshold=params.get("onset_threshold", 0.5),
        frame_threshold=params.get("frame_threshold", 0.3),
        minimum_note_length_seconds=params.get("minimum_note_length_seconds"),
        midi_tempo=params.get("midi_tempo"),
    )

    # Validate again at the publication boundary, including mutated/constructed models.
    output = MidiTranscriptionOutput.model_validate(provider.run(provider_input).model_dump())

    try:
        output.midi_path.resolve().relative_to(output_dir.resolve())
    except ValueError as exc:
        raise ValueError("Transcription output must be inside its job directory") from exc
    _validate_midi_structure(output.midi_path)

    notes = sorted(output.note_events, key=lambda note: (note.start_time, note.pitch, note.end_time))
    sustain = sorted(output.sustain, key=lambda event: event.time)
    payload = PerformanceNotes(
        duration_seconds=max(
            source_duration,
            max((note.end_time for note in notes), default=0.0),
            max((event.time for event in sustain), default=0.0),
        ),
        note_end_semantics=output.note_end_semantics,
        notes=[IdentifiedNote(id=f"note-{index}", **note.model_dump()) for index, note in enumerate(notes)],
        sustain=sustain,
    )
    notes_path = output_dir / "notes.json"
    with notes_path.open("x", encoding="utf-8") as notes_file:
        notes_file.write(payload.model_dump_json())

    metadata = ArtifactMetadata(
        confidence=output.confidence,
        model_provider_key=output.model_metadata.provider_key,
        model_name=output.model_metadata.model_name,
        model_version=output.model_metadata.model_version,
        model_params=output.model_metadata.params_used,
        processing_time_seconds=output.model_metadata.processing_time_seconds,
        duration_seconds=payload.duration_seconds,
    )
    return [
        OutputFile(ArtifactType.MIDI_FILE, output.midi_path, metadata),
        OutputFile(
            ArtifactType.NOTE_EVENTS,
            notes_path,
            metadata.model_copy(update={"extra": {
                "format": "json",
                "schema_version": payload.schema_version,
                "note_count": len(payload.notes),
            }}),
        ),
    ]


def _validate_midi_structure(path: Path) -> None:
    """Parse provider output before registering it as a playable MIDI artifact."""
    stream = BytesIO(path.read_bytes())
    try:
        midi = MidiFile(file=stream, clip=False)
        if not midi.tracks or midi.ticks_per_beat == 0:
            raise ValueError("Missing tracks or timing resolution")
        if any(not track or track[-1].type != "end_of_track" for track in midi.tracks):
            raise ValueError("Missing end-of-track event")
        if stream.read(1):
            raise ValueError("Trailing data outside declared MIDI tracks")
    except (EOFError, OSError, ValueError, KeyError) as exc:
        raise ValueError("Transcription provider did not produce a readable MIDI file") from exc
