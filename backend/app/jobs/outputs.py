"""Validated output files prepared by capability handlers."""
from dataclasses import dataclass
from pathlib import Path

from app.artifacts.schemas import ArtifactType, ArtifactMetadata


@dataclass(frozen=True)
class OutputFile:
    type: ArtifactType
    path: Path
    metadata: ArtifactMetadata
