"""
MIDI transcription capability definition.

Contract: convert an audio file to MIDI and structured note events.
Provider implementations live in backend/app/providers/midi/.
"""
from pathlib import Path
from math import isfinite
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.capabilities.base import BaseCapabilityInput, BaseCapabilityOutput

CAPABILITY_NAME = "midi_transcription"


class MidiTranscriptionJobParams(BaseModel):
    """Client-supplied knobs for the MIDI transcription capability."""

    model_config = ConfigDict(extra="forbid")

    provider_key: str | None = None
    onset_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    frame_threshold: float = Field(default=0.3, ge=0.0, le=1.0)
    minimum_note_length_seconds: float | None = Field(default=None, gt=0.0)
    midi_tempo: int | None = Field(default=None, gt=0)


class MidiTranscriptionInput(BaseCapabilityInput):
    audio_path: Path
    output_dir: Path
    onset_threshold: float = 0.5
    frame_threshold: float = 0.3
    minimum_note_length_seconds: float | None = None
    midi_tempo: int | None = None


class NoteEvent(BaseModel):
    start_time: float = Field(ge=0, allow_inf_nan=False)
    end_time: float = Field(gt=0, allow_inf_nan=False)
    pitch: int = Field(ge=0, le=127)
    velocity: int = Field(ge=0, le=127)
    confidence: float | None = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def validate_note_interval(self):
        if self.end_time <= self.start_time:
            raise ValueError("A note must end after it starts")
        return self


class SustainEvent(BaseModel):
    time: float = Field(ge=0, allow_inf_nan=False)
    value: int = Field(ge=0, le=127)


NoteEndSemantics = Literal["key_release", "pedal_extended", "unknown"]


class IdentifiedNote(NoteEvent):
    id: str = Field(min_length=1)


class PerformanceNotes(BaseModel):
    schema_version: Literal[1] = 1
    duration_seconds: float = Field(ge=0, allow_inf_nan=False)
    note_end_semantics: NoteEndSemantics
    notes: list[IdentifiedNote]
    sustain: list[SustainEvent] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_timeline(self):
        ids = [note.id for note in self.notes]
        if len(ids) != len(set(ids)):
            raise ValueError("Note IDs must be unique within a result")
        if any(note.end_time > self.duration_seconds for note in self.notes):
            raise ValueError("Notes must fit within the performance duration")
        if any(event.time > self.duration_seconds for event in self.sustain):
            raise ValueError("Sustain events must fit within the performance duration")
        return self


class MidiTranscriptionOutput(BaseCapabilityOutput):
    midi_path: Path
    note_events: list[NoteEvent]
    note_count: int = Field(ge=0, strict=True)
    confidence: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    mean_confidence: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
    note_end_semantics: NoteEndSemantics = "unknown"
    sustain: list[SustainEvent] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_output(self):
        if self.note_count != len(self.note_events):
            raise ValueError("note_count must match the emitted note events")
        elapsed = self.model_metadata.processing_time_seconds
        if not isfinite(elapsed) or elapsed < 0:
            raise ValueError("Processing time must be finite and nonnegative")
        return self
