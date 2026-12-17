"""Prepare stem separation output files for publication."""
from pathlib import Path

from app.artifacts.schemas import ArtifactType, ArtifactMetadata
from app.capabilities.stems import StemSeparationInput
from app.jobs.outputs import OutputFile


def handle_stem_separation(
    provider, audio_path: Path, output_dir: Path, params: dict,
) -> list[OutputFile]:
    output = provider.run(StemSeparationInput(
        audio_path=audio_path,
        output_dir=output_dir,
        stems_requested=params.get("stems_requested", ["vocals", "drums", "bass", "other"]),
    ))

    return [
        OutputFile(
            ArtifactType.STEM_AUDIO,
            stem_file.output_path,
            ArtifactMetadata(
                confidence=stem_file.confidence,
                model_provider_key=output.model_metadata.provider_key,
                model_name=output.model_metadata.model_name,
                model_version=output.model_metadata.model_version,
                model_params=output.model_metadata.params_used,
                processing_time_seconds=output.model_metadata.processing_time_seconds,
                sample_rate=output.sample_rate,
                stem_name=stem_file.stem_name,
            ),
        )
        for stem_file in output.stems
    ]
