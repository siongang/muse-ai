"""Artifact API schemas."""
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ArtifactMetadataResponse(BaseModel):
    confidence: Optional[float] = None
    model_provider_key: Optional[str] = None
    model_name: Optional[str] = None
    model_version: Optional[str] = None
    model_params: dict[str, Any] = Field(default_factory=dict)
    processing_time_seconds: Optional[float] = None
    duration_seconds: Optional[float] = None
    sample_rate: Optional[int] = None
    channels: Optional[int] = None
    stem_name: Optional[str] = None
    extra: dict[str, Any] = Field(default_factory=dict)


class ArtifactResponse(BaseModel):
    id: UUID
    type: str
    project_id: UUID
    producing_job_id: Optional[UUID] = None
    parent_artifact_id: Optional[UUID] = None
    storage_path: str
    file_size_bytes: Optional[int] = None
    metadata: ArtifactMetadataResponse
    download_url: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SourceAudioUploadResponse(BaseModel):
    artifact_id: UUID
    filename: str
    project_id: UUID
    duration: Optional[float] = None
    sample_rate: Optional[int] = None
    channels: Optional[int] = None
    format: Optional[str] = None


class YouTubeAudioRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    video_id: str = Field(strict=True, min_length=11, max_length=11, pattern=r"^[A-Za-z0-9_-]{11}$")


class RecordingSummary(BaseModel):
    project_id: UUID
    artifact_id: UUID
    title: str
    filename: str | None
    created_at: datetime
