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

test("panning across a pixel edge eases both extrema without losing the transient", () => {
  const wave = { state: "ready" as const, step: 1, peaks: Float32Array.of(0, 0, -.5, 1, 0, 0) };
  assert.deepEqual([...waveformColumns(wave, .25, 2, 2)], [-.25, .5, -.5, 1]);
  assert.deepEqual([...waveformColumns(wave, .5, 2, 2)], [-.5, 1, -.5, 1]);
  assert.deepEqual([...waveformColumns(wave, .75, 2, 2)], [-.5, 1, -.25, .5]);
  // Each bin spans two pixels at this zoom.
  assert.deepEqual([...waveformColumns(wave, .625, 1, 2)], [-.25, .5, -.5, 1]);
});

test("a tiny zoom change at a bin boundary keeps the same peak in the same column", () => {
  const wave = { state: "ready" as const, step: .001, peaks: Float32Array.of(0, 0, -1, 1, 0, 0, 0, 0) };
  for (const seconds of [.003999999, .004, .004000001]) {
    const [low, high, nextLow, nextHigh] = waveformColumns(wave, 0, seconds, 2);
    assert.equal(low, -1);
    assert.equal(high, 1);
    assert.ok(Math.abs(nextLow) < .00001 && Math.abs(nextHigh) < .00001);
  }
});
