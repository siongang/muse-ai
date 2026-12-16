"""Experimental Beat This decoder comparison for the offline benchmark."""

from pathlib import Path

import torch
from beat_this.inference import Audio2Frames
from beat_this.model.postprocessor import Postprocessor

from .guided_grid import guided_grid


class BeatThisBenchmark:
    def __init__(self, checkpoint: Path, *, compare_dbn: bool = False):
        torch.set_num_threads(1)
        self.model = Audio2Frames(checkpoint_path=str(checkpoint), device="cpu")
        self.decoders = {"beat_this": Postprocessor(type="minimal")}
        if compare_dbn:
            self.decoders["beat_this_dbn"] = Postprocessor(type="dbn")

    def estimate(self, samples, sample_rate: int, *, guide=None):
        beat, downbeat = self.model(samples, sample_rate)
        estimates = {name: decode(beat, downbeat) for name, decode in self.decoders.items()}
        if guide is not None:
            first_downbeat, period, meter = guide
            estimates["beat_this_guided"] = guided_grid(
                beat.detach().cpu().numpy(), first_downbeat, period, meter, len(samples) / sample_rate
            )
        return estimates
