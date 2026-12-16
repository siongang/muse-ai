"""Experimental Beat This decoder comparison for the offline benchmark."""

from pathlib import Path

import torch
from beat_this.inference import Audio2Frames
from beat_this.model.postprocessor import Postprocessor


class BeatThisBenchmark:
    def __init__(self, checkpoint: Path, *, compare_dbn: bool = False):
        torch.set_num_threads(1)
        self.model = Audio2Frames(checkpoint_path=str(checkpoint), device="cpu")
        self.decoders = {"beat_this": Postprocessor(type="minimal")}
        if compare_dbn:
            self.decoders["beat_this_dbn"] = Postprocessor(type="dbn")

    def estimate(self, samples, sample_rate: int):
        beat, downbeat = self.model(samples, sample_rate)
        return {name: decode(beat, downbeat) for name, decode in self.decoders.items()}
