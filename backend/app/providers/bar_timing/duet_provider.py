"""Run the opt-in DuET adapter under its own Python runtime."""
import json
from pathlib import Path
import subprocess
from time import monotonic

from app.capabilities.bar_timing import BarMap, BarTimingInput, BarTimingOutput, CAPABILITY_NAME
from app.capabilities.base import ModelMetadata
from app.capabilities.duet_runtime import duet_available, duet_runtime
from app.providers.base import BaseProvider


class DuetProvider(BaseProvider[BarTimingInput, BarTimingOutput]):
    capability = CAPABILITY_NAME
    provider_key = "duet"

    @property
    def is_available(self) -> bool:
        return duet_available()

    def run(self, input: BarTimingInput) -> BarTimingOutput:
        runtime = duet_runtime()
        if runtime is None:
            raise RuntimeError("DuET local evaluation runtime is unavailable")
        started = monotonic()
        try:
            completed = subprocess.run(
                [str(runtime.python), "-B", str(Path(__file__).with_name("duet_runner.py")),
                 str(input.midi_path), str(runtime.model_dir), str(input.duration_seconds)],
                cwd=input.output_dir, env=runtime.subprocess_env(), stdin=subprocess.DEVNULL,
                capture_output=True, text=True, timeout=900, check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError("DuET exceeded its 15-minute CPU budget") from exc
        if completed.returncode:
            raise RuntimeError("DuET could not estimate measures from this MIDI")
        result = json.loads(completed.stdout)
        return BarTimingOutput(
            bar_map=BarMap(measures=result["measures"]),
            model_metadata=ModelMetadata(
                provider_key=self.provider_key,
                model_name="DuET",
                model_version=result["model_version"],
                params_used={
                    "package_version": result["package_version"],
                    "weights_sha256": result["weights_sha256"],
                    "device": "cpu",
                },
                processing_time_seconds=monotonic() - started,
            ),
        )
