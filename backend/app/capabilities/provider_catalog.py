"""Provider descriptors for discovery without loading execution adapters."""
from dataclasses import dataclass
from importlib.util import find_spec
from pathlib import Path
from typing import Callable

from app.capabilities.duet_runtime import duet_available
from app.capabilities.worker_runtime import isolated_workers, worker_available

TRANSKUN_CONFIG = "2.0.conf"
TRANSKUN_CHECKPOINT = "2.0.pt"
TRANSKUN_THRESHOLDS = (0.5, 0.3)
_TRANSKUN_RUNTIME = ("torch", "torchaudio", "moduleconf", "soxr", "pydub", "pretty_midi", "mir_eval")


def transkun_available() -> bool:
    package = find_spec("transkun")
    if package is None or not package.submodule_search_locations:
        return False
    if not all(find_spec(module) is not None for module in _TRANSKUN_RUNTIME):
        return False
    return any(
        (Path(location) / "pretrained" / TRANSKUN_CONFIG).is_file()
        and (Path(location) / "pretrained" / TRANSKUN_CHECKPOINT).is_file()
        for location in package.submodule_search_locations
    )


@dataclass(frozen=True)
class ProviderDescriptor:
    capability: str
    provider_key: str
    description: str
    adapter_module: str
    adapter_class: str
    probe: Callable[[], bool]

    @property
    def is_available(self) -> bool:
        return worker_available(self.provider_key) if isolated_workers() else self.probe()


PROVIDERS = {
    (provider.capability, provider.provider_key): provider
    for provider in (
        ProviderDescriptor(
            "stem_separation", "demucs_htdemucs", "Separate mixed audio with Demucs htdemucs.",
            "app.providers.stems.demucs", "DemucsHtdemucsProvider",
            lambda: find_spec("demucs") is not None,
        ),
        ProviderDescriptor(
            "midi_transcription", "basic_pitch_v2",
            "Transcribe isolated audio; amplitudes set velocity, not confidence.",
            "app.providers.midi.basic_pitch", "BasicPitchProvider",
            lambda: find_spec("basic_pitch") is not None,
        ),
        ProviderDescriptor(
            "midi_transcription", "transkun_v2",
            "Transcribe solo piano with the optional Transkun V2 CPU runtime.",
            "app.providers.midi.transkun", "TranskunProvider", transkun_available,
        ),
        ProviderDescriptor(
            "bar_timing", "duet",
            "Estimate piano measure boundaries with DuET for local noncommercial evaluation.",
            "app.providers.bar_timing.duet_provider", "DuetProvider", duet_available,
        ),
    )
}


def providers_for(capability: str) -> list[ProviderDescriptor]:
    return [provider for provider in PROVIDERS.values() if provider.capability == capability]
