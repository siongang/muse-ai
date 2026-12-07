"""Persisted note events reject invalid timelines before publication."""
import pytest
from pydantic import ValidationError

from app.capabilities.base import ModelMetadata
from app.capabilities.midi import (
    IdentifiedNote, MidiTranscriptionOutput, NoteEvent, PerformanceNotes, SustainEvent,
)


def note():
    return dict(start_time=0, end_time=1, pitch=60, velocity=80)


@pytest.mark.parametrize(('field', 'value'), [
    ('start_time', float('nan')), ('start_time', float('inf')),
    ('end_time', float('inf')), ('end_time', float('-inf')),
    ('start_time', -1), ('end_time', 0), ('pitch', 128), ('velocity', -1),
    ('confidence', float('nan')),
])
def test_invalid_note_values(field, value):
    payload = note()
    payload[field] = value
    with pytest.raises(ValidationError):
        NoteEvent(**payload)


def test_note_end_must_follow_start():
    with pytest.raises(ValidationError):
        NoteEvent(start_time=2, end_time=1, pitch=60, velocity=80)


@pytest.mark.parametrize('time', [float('inf'), float('nan'), -1])
def test_invalid_pedal_times(time):
    with pytest.raises(ValidationError):
        SustainEvent(time=time, value=127)


@pytest.mark.parametrize('duration', [float('inf'), float('nan'), -1])
def test_invalid_performance_duration(duration):
    with pytest.raises(ValidationError):
        PerformanceNotes(duration_seconds=duration, note_end_semantics='unknown', notes=[])


def test_performance_ids_unique_and_events_within_declared_extent():
    first = IdentifiedNote(id='note-0', **note())
    with pytest.raises(ValidationError):
        PerformanceNotes(duration_seconds=2, note_end_semantics='unknown', notes=[first, first])
    with pytest.raises(ValidationError):
        PerformanceNotes(duration_seconds=0.5, note_end_semantics='unknown', notes=[first])
    with pytest.raises(ValidationError):
        PerformanceNotes(duration_seconds=1, note_end_semantics='unknown', notes=[],
                         sustain=[SustainEvent(time=2, value=0)])


@pytest.mark.parametrize('count', [-1, 1, 0.0])
def test_output_count_must_be_exact_integer(count, tmp_path):
    with pytest.raises(ValidationError):
        MidiTranscriptionOutput(
            midi_path=tmp_path / 'empty.mid', note_events=[], note_count=count,
            model_metadata=ModelMetadata(provider_key='test', model_name='test',
                model_version='test', processing_time_seconds=0),
        )


def test_empty_performance_and_key_release_semantics_round_trip():
    payload = PerformanceNotes(duration_seconds=0, note_end_semantics='key_release', notes=[])
    assert PerformanceNotes.model_validate_json(payload.model_dump_json()) == payload
