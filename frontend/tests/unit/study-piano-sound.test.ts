import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pianoBank } from '../../src/features/study/piano-sound';
import { prepareStudySource } from '../../src/features/study/player-source';
import { applyPedal, type Song } from '../../src/features/study/song';

function createContext() {
  const allocations: AudioBuffer[] = [];
  const context = {
    sampleRate: 48000,
    createBuffer(_channels: number, length: number, sampleRate: number) {
      const samples = new Float32Array(length);
      const buffer = { length, sampleRate, duration: length / sampleRate, getChannelData: () => samples };
      allocations.push(buffer as unknown as AudioBuffer);
      return buffer;
    },
  } as unknown as BaseAudioContext;
  return { context, allocations };
}

test('prepares longer held notes without regenerating or restarting shared voices', async () => {
  const { context, allocations } = createContext();
  const song: Song = {
    id: 'sustain', title: 'Pedal sustain', kind: 'midi', duration: 9,
    notes: applyPedal([
      { id: 'short', pitch: 41, start: 0, end: .2, velocity: 40 },
      { id: 'long', pitch: 41, start: 1, end: 3.4, velocity: 70 },
      { id: 'bright', pitch: 41, start: 5, end: 5.2, velocity: 95 },
    ], [{ time: 2, value: 127 }, { time: 4.1, value: 0 }], 9),
  };
  const prepared = await prepareStudySource(song, context, pianoBank(context), new AbortController().signal);
  const clips = prepared.session.tracks.filter(track => track.kind === 'midi').flatMap(track => track.clips);
  const [short, long, bright] = clips;
  const longBuffer = prepared.buffers.get(long.assetId)!;
  assert.equal(clips.length, 3);
  assert.equal(allocations.length, 3, 'one buffer per tone color and one silent extent');
  assert.equal(prepared.buffers.get(short.assetId), longBuffer);
  assert.ok(prepared.buffers.get(bright.assetId)!.duration < longBuffer.duration);
  assert.equal(long.start, 1);
  assert.equal(long.in, 0);
  const held = song.notes[1].soundEnd - song.notes[1].start;
  assert.ok(long.duration >= held && long.duration <= held + .055);

  const samples = longBuffer.getChannelData(0);
  const lateSamples = samples.slice(2.4 * longBuffer.sampleRate, 2.5 * longBuffer.sampleRate);
  assert.ok(Math.max(...lateSamples) > .0001, 'the tail remains audible after the old buffer cutoff');
  const endFrame = long.duration * longBuffer.sampleRate;
  const frame = Math.floor(endFrame);
  const amplitudeAtCut = samples[frame] + (samples[frame + 1] - samples[frame]) * (endFrame - frame);
  assert.ok(Math.abs(amplitudeAtCut) < 1e-7, 'the release ends at a zero crossing');
});

test('long voices preserve the original attack and cap allocation with a faded tail', () => {
  const { context } = createContext();
  const bank = pianoBank(context);
  const short = bank.get(41, false);
  const full = bank.get(41, false, 1800);
  assert.equal(full.duration, 6);
  assert.equal(bank.get(41, false, 5.77), full);
  const normalAttackFrames = .5 * short.sampleRate;
  const initial = short.getChannelData(0).subarray(0, normalAttackFrames);
  const extended = full.getChannelData(0);
  assert.deepEqual(extended.subarray(0, normalAttackFrames), initial);
  assert.equal(extended[extended.length - 1] + 0, 0);
  assert.ok(Math.max(...extended.slice(-1000).map(Math.abs)) < .00007);
});
