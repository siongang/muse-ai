"""Estimate measure boundaries on a piano performance's original clock."""
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.capabilities.base import BaseCapabilityInput, BaseCapabilityOutput

CAPABILITY_NAME = "bar_timing"


class BarTimingJobParams(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider_key: str = Field(min_length=1)


class BarTimingInput(BaseCapabilityInput):
    midi_path: Path
    output_dir: Path
    duration_seconds: float = Field(ge=0, allow_inf_nan=False)


class Measure(BaseModel):
    model_config = ConfigDict(extra="forbid")
    number: int = Field(ge=0, strict=True)
    start: float = Field(ge=0, allow_inf_nan=False)
    end: float = Field(gt=0, allow_inf_nan=False)
    meter: str = Field(pattern=r"^[1-9][0-9]*/[1-9][0-9]*$")

    @model_validator(mode="after")
    def positive_interval(self):
        if self.end <= self.start:
            raise ValueError("A measure must end after it starts")
        return self


class BarMap(BaseModel):
    schema_version: Literal[1] = 1
    measures: list[Measure]

    @model_validator(mode="after")
    def ordered_measures(self):
        for previous, current in zip(self.measures, self.measures[1:]):
            if current.number <= previous.number or current.start < previous.end:
                raise ValueError("Measure numbers must increase and intervals cannot overlap")
        return self


class BarTimingOutput(BaseCapabilityOutput):
    bar_map: BarMap
    confidence: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)
