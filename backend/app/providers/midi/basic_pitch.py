"""
BasicPitch provider for midi_transcription capability.

This is the ONLY place in the codebase that imports basic_pitch.
Implements BaseProvider[MidiTranscriptionInput, MidiTranscriptionOutput].
"""
import logging
import time
from importlib.metadata import version

from app.capabilities.base import ModelMetadata
from app.capabilities.midi import (
    MidiTranscriptionInput,
    MidiTranscriptionOutput,
    NoteEvent,
)
from app.providers.base import BaseProvider

logger = logging.getLogger(__name__)

_DEFAULT_MIDI_TEMPO = 120
_DEFAULT_MINIMUM_SECONDS = 0.05


class BasicPitchProvider(BaseProvider[MidiTranscriptionInput, MidiTranscriptionOutput]):
    """Transcribe isolated audio; amplitudes set velocity, not confidence."""

    provider_key = "basic_pitch_v2"
    capability = "midi_transcription"

    @property
    def is_available(self) -> bool:
        try:
            import basic_pitch  # noqa: F401
            return True
        except ImportError:
            return False

    def validate_runtime(self) -> None:
        super().validate_runtime()
        from basic_pitch import ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import Model
        Model(ICASSP_2022_MODEL_PATH)

    def run(self, input: MidiTranscriptionInput) -> MidiTranscriptionOutput:
        from basic_pitch import ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import predict

        start = time.monotonic()
        midi_tempo = input.midi_tempo if input.midi_tempo is not None else _DEFAULT_MIDI_TEMPO
        minimum_seconds = input.minimum_note_length_seconds or _DEFAULT_MINIMUM_SECONDS

        logger.info(f"Running BasicPitch on {input.audio_path}")

        _, midi_data, note_events = predict(
            str(input.audio_path),
            model_or_model_path=ICASSP_2022_MODEL_PATH,
            onset_threshold=input.onset_threshold,
            frame_threshold=input.frame_threshold,
            minimum_note_length=minimum_seconds * 1000,
            midi_tempo=midi_tempo,
        )

        input.output_dir.mkdir(parents=True, exist_ok=True)
        midi_out_path = input.output_dir / (input.audio_path.stem + ".mid")
        midi_data.write(str(midi_out_path))

        notes = [
            NoteEvent(
                start_time=float(start_time),
                end_time=float(end_time),
                pitch=int(pitch),
                velocity=round(127 * float(amplitude)),
            )
            for start_time, end_time, pitch, amplitude, _ in note_events
        ]
        elapsed = time.monotonic() - start

        return MidiTranscriptionOutput(
            midi_path=midi_out_path,
            note_events=notes,
            note_count=len(notes),
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="basic_pitch",
                model_version=version("basic-pitch"),
                params_used={
                    "checkpoint": f"{ICASSP_2022_MODEL_PATH.parent.name}/{ICASSP_2022_MODEL_PATH.name}",
                    "onset_threshold": input.onset_threshold,
                    "frame_threshold": input.frame_threshold,
                    "minimum_note_length_seconds": minimum_seconds,
                    "midi_tempo": midi_tempo,
                },
                processing_time_seconds=round(elapsed, 2),
            ),
        )
