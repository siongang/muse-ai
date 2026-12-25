import assert from "node:assert/strict";
import { test } from "node:test";
import { measureWaveform, waveformColumns } from "../../src/session/waveform";

test("preserves stereo extrema, leading silence and the last partial step", async () => {
  const channels = [
    Float32Array.of(0, 0, .75, -.25, .5),
    Float32Array.of(0, 0, -.75, .25, 0),
  ];
  const waveform = await measureWaveform({
    numberOfChannels: 2, sampleRate: 4000, length: 5, getChannelData: i => channels[i],
  }, new AbortController().signal);
  assert.ok(waveform.state === "ready");
  assert.equal(waveform.step, 2 / 4000);
  assert.deepEqual([...waveform.peaks], [0, 0, -.75, .75, 0, .5]);
});

test("overview keeps transients, zoom uses source time and the tail stays silent", () => {
  const wave = {
    state: "ready" as const, step: .25,
    peaks: Float32Array.of(0, .125, -.25, 1, -.5, .25, -.125, .5),
  };
  assert.deepEqual([...waveformColumns(wave, 0, 1, 2)], [-.25, 1, -.5, .5]);
  assert.deepEqual([...waveformColumns(wave, .5, .25, 2)], [-.5, .25, -.5, .25]);
  assert.deepEqual([...waveformColumns(wave, .75, .5, 2)], [-.125, .5, 0, 0]);
});
