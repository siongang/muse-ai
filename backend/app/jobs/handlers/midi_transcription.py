"""
MIDI transcription job handler.

Orchestrates: input artifact → BasicPitchProvider (or any registered provider) → output artifacts.
Does NOT import basic_pitch directly. Uses the provider passed in from the dispatcher.
"""
import logging
from io import BytesIO

from pathlib import Path
from uuid import UUID

from mido import MidiFile
from sqlalchemy.orm import Session

from app.artifacts.schemas import ArtifactType, ArtifactMetadata
from app.artifacts.service import ArtifactService
from app.capabilities.midi import (
    IdentifiedNote, MidiTranscriptionInput, MidiTranscriptionOutput, PerformanceNotes,
)
from app.core.constants import JobStatus, STORAGE_ROOT
from app.services.job_service import JobService
from app.storage.local_storage import LocalStorage

logger = logging.getLogger(__name__)


def handle_midi_transcription(job, provider, db: Session) -> dict:
    """
    Execute MIDI transcription for a job.

    Args:
        job: Job DB model (job.type must be "midi_transcription")
        provider: A registered BaseProvider[MidiTranscriptionInput, MidiTranscriptionOutput]
        db: Active database session

    Returns:
        dict with status and output_artifact_ids
    """
    job_service = JobService(db)
    artifact_service = ArtifactService(db)
    storage = LocalStorage(Path(STORAGE_ROOT))

    input_artifact_id = (job.input or {}).get("input_artifact_id")
    if not input_artifact_id:
        raise ValueError("Job input missing input_artifact_id")

    source_artifact = artifact_service.get_required(UUID(input_artifact_id))
    if source_artifact.project_id != job.project_id:
        raise ValueError("Transcription input must belong to the job project")
    if source_artifact.type not in {ArtifactType.AUDIO_FILE.value, ArtifactType.STEM_AUDIO.value}:
        raise ValueError("Transcription requires an audio artifact")
    audio_path = storage.root / source_artifact.storage_path
    if not audio_path.exists():
        raise FileNotFoundError(f"Input artifact file not found for id {input_artifact_id}")

    output_dir = storage.job_path(str(job.id)) / "midi"
    output_dir.mkdir(parents=True, exist_ok=True)

    params = job.params or {}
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
    source_duration = (source_artifact.artifact_metadata or {}).get("duration_seconds") or 0.0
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
    notes_path.write_text(payload.model_dump_json(), encoding="utf-8")

    metadata = ArtifactMetadata(
        confidence=output.confidence,
        model_provider_key=output.model_metadata.provider_key,
        model_name=output.model_metadata.model_name,
        model_version=output.model_metadata.model_version,
        model_params=output.model_metadata.params_used,
        processing_time_seconds=output.model_metadata.processing_time_seconds,
        duration_seconds=payload.duration_seconds,
    )
    artifact_files = (
        (ArtifactType.MIDI_FILE, output.midi_path, metadata),
        (
            ArtifactType.NOTE_EVENTS,
            notes_path,
            metadata.model_copy(update={"extra": {
                "format": "json",
                "schema_version": payload.schema_version,
                "note_count": len(payload.notes),
            }}),
        ),
    )
    output_artifact_ids = [
        str(artifact_service.create(
            artifact_type=artifact_type,
            project_id=job.project_id,
            storage_path=str(path.relative_to(storage.root)),
            producing_job_id=job.id,
            parent_artifact_id=source_artifact.id,
            file_size_bytes=path.stat().st_size,
            metadata=file_metadata,
        ).id)
        for artifact_type, path, file_metadata in artifact_files
    ]

    job_service.update_job_status(
        job.id,
        JobStatus.SUCCEEDED,
        progress=1.0,
        output={"artifact_ids": output_artifact_ids},
    )
    db.commit()

    logger.info(f"MIDI transcription job {job.id} succeeded. {len(output_artifact_ids)} artifacts created.")
    return {"status": "succeeded", "output_artifact_ids": output_artifact_ids}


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
