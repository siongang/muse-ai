"""Optional CPU adapter for the packaged Transkun V2 piano model."""
import hashlib
from functools import cached_property
from importlib.metadata import version
from importlib.resources import as_file, files
from pathlib import Path
from time import monotonic

from app.capabilities.base import ModelMetadata
from app.capabilities.midi import (
    MidiTranscriptionInput,
    MidiTranscriptionOutput,
    NoteEvent,
    SustainEvent,
)
from app.providers.base import BaseProvider
from app.capabilities.provider_catalog import (
    TRANSKUN_CHECKPOINT,
    TRANSKUN_CONFIG,
    TRANSKUN_THRESHOLDS,
    transkun_available,
)

_CHECKPOINT_SHA256 = "50a80010effc2a59ffcd068a95cd2b29bd7f23a27a3515bc3ccd209c89a3d44c"
_MINIMUM_NOTE_SECONDS = 0.015
_DEFAULT_MIDI_TEMPO = 120


class TranskunProvider(BaseProvider[MidiTranscriptionInput, MidiTranscriptionOutput]):
    """Transcribe solo piano with the optional Transkun V2 CPU runtime."""

    provider_key = "transkun_v2"
    capability = "midi_transcription"

    @property
    def is_available(self) -> bool:
        return transkun_available()

    def validate_runtime(self) -> None:
        super().validate_runtime()
        # Resolve imports and load the checkpoint before advertising readiness.
        import soxr
        from transkun.Data import writeMidi
        from transkun.transcribe import readAudio
        _ = self.model

    @cached_property
    def model(self):
        import moduleconf
        import torch

        pretrained = files("transkun") / "pretrained"
        with (pretrained / TRANSKUN_CHECKPOINT).open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
            if digest != _CHECKPOINT_SHA256:
                raise ValueError(f"Transkun checkpoint {TRANSKUN_CHECKPOINT} failed SHA-256 verification.")
            stream.seek(0)
            weights = torch.load(stream, map_location="cpu", weights_only=True)
        state = weights["best_state_dict"] if "best_state_dict" in weights else weights["state_dict"]
        with as_file(pretrained / TRANSKUN_CONFIG) as config_path:
            config = moduleconf.parseFromFile(str(config_path))["Model"]
        model = config.module.TransKun(conf=config.config)
        model.load_state_dict(state, strict=True)
        return model.to("cpu").eval(), digest

    def run(self, inputs: MidiTranscriptionInput) -> MidiTranscriptionOutput:
        if (inputs.onset_threshold, inputs.frame_threshold) != TRANSKUN_THRESHOLDS:
            raise ValueError("Transkun uses fixed onset and frame settings.")

        import soxr
        import torch
        from pretty_midi import PrettyMIDI
        from transkun.Data import writeMidi
        from transkun.transcribe import readAudio

        start = monotonic()
        model, digest = self.model
        rate, audio = readAudio(str(inputs.audio_path))
        if rate != model.fs:
            audio = soxr.resample(audio, rate, model.fs)
        with torch.inference_mode():
            estimate = model.transcribe(torch.from_numpy(audio), discardSecondHalf=False)

        piano = writeMidi(estimate).instruments[0]
        minimum_seconds = inputs.minimum_note_length_seconds or _MINIMUM_NOTE_SECONDS
        piano.notes = [
            note for note in piano.notes
            if note.end - note.start >= minimum_seconds and note.velocity > 0
        ]
        midi_tempo = inputs.midi_tempo or _DEFAULT_MIDI_TEMPO
        midi = PrettyMIDI(initial_tempo=midi_tempo, resolution=960)
        midi.instruments.append(piano)
        output_path = inputs.output_dir / f"{inputs.audio_path.stem}.mid"
        output_path.parent.mkdir(parents=True, exist_ok=True)
        midi.write(str(output_path))

        notes = [
            NoteEvent(start_time=note.start, end_time=note.end, pitch=note.pitch, velocity=note.velocity)
            for note in piano.notes
        ]
        sustain = [
            SustainEvent(time=event.time, value=event.value)
            for event in piano.control_changes if event.number == 64
        ]
        return MidiTranscriptionOutput(
            midi_path=output_path,
            note_events=notes,
            note_count=len(notes),
            sustain=sustain,
            note_end_semantics="key_release",
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="transkun",
                model_version=version("transkun"),
                params_used={
                    "checkpoint": TRANSKUN_CHECKPOINT,
                    "checkpoint_sha256": digest,
                    "device": "cpu",
                    "minimum_note_length_seconds": minimum_seconds,
                    "midi_tempo": midi_tempo,
                },
                processing_time_seconds=monotonic() - start,
            ),
        )
