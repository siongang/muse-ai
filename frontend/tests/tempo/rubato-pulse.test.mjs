import assert from 'node:assert/strict';
import test from 'node:test';
import { practicePulse } from './practice-pulse.mjs';
import { rubatoPulse } from './rubato-pulse.mjs';

const period = 0.375;
const slowerPeriod = 0.5;

function anchorsFromGaps(gaps) {
  const beats = [0.25];
  for (const gap of gaps) beats.push(beats.at(-1) + gap);
  return beats;
}

function onsetHints(start, end, interval, signalStrength = 0.86) {
  const hints = [];
  for (let time = start + 0.05; time < end; time += 0.10) {
    hints.push({ time, interval, signal_strength: signalStrength, note_count: 1 });
  }
  return hints;
}

function slowdownFixture() {
  const regularGaps = Array(16).fill(period);
  const beats = anchorsFromGaps([...regularGaps, ...Array(3).fill(slowerPeriod), ...regularGaps]);
  const start = beats[regularGaps.length];
  const end = beats[regularGaps.length + 3];
  const tempo = onsetHints(beats[0], beats.at(-1), period);
  return { input: { beats, tempo, duration: beats.at(-1) + period }, start, end };
}

function assertUnchangedGrid(input) {
  const baseline = practicePulse(input, { size: 4 });
  const corrected = rubatoPulse(input);
  assert.deepEqual(corrected.beats, baseline.beats);
  assert.deepEqual(corrected.sections, baseline.sections);
  assert.deepEqual(corrected.downbeats, baseline.downbeats);
  return corrected;
}

test('restores one click lost to a short decoder slowdown and preserves the later phase', () => {
  const { input, start, end } = slowdownFixture();
  const baseline = practicePulse(input, { size: 4 });
  const corrected = rubatoPulse(input);

  assert.equal(baseline.beats.length, input.beats.length);
  assert.equal(corrected.beats.length, baseline.beats.length + 1);
  assert.deepEqual(corrected.downbeats, []);
  assert.equal(corrected.recoveries.length, 1);
  const change = corrected.recoveries[0];
  assert.equal(change.start, start);
  assert.equal(change.toBpm, 60 / period);
  assert.ok(change.fromBpm < change.toBpm);
  assert.deepEqual(
    corrected.sections.map(({ start, end }) => [start, end]),
    baseline.sections.map(({ start, end }) => [start, end]),
  );
  for (const section of corrected.sections) {
    assert.ok(corrected.beats.includes(section.start));
    assert.ok(corrected.beats.includes(section.end));
  }

  const affected = baseline.sections.filter(section => section.start < end && section.end > start);
  const left = affected[0].start;
  const right = affected.at(-1).end;
  const outside = time => time <= left || time >= right;
  assert.deepEqual(corrected.beats.filter(outside), baseline.beats.filter(outside));
  assert.deepEqual(corrected.beats, anchorsFromGaps(Array(baseline.beats.length).fill(period)));
});

test('preserves a real slowdown supported by slower interval hints', () => {
  const { input, start, end } = slowdownFixture();
  const tempo = input.tempo.map(hint => hint.time >= start && hint.time < end
    ? { ...hint, interval: slowerPeriod }
    : hint);
  assertUnchangedGrid({ ...input, tempo });
});

test('preserves the baseline grid when interval hints are absent or weak', () => {
  const { input } = slowdownFixture();
  assertUnchangedGrid({ ...input, tempo: [] });
  assertUnchangedGrid({ ...input, tempo: input.tempo.map(hint => ({ ...hint, signal_strength: 0.05 })) });
});

test('counts simultaneous interval hints as evidence from one onset', () => {
  const { input, start, end } = slowdownFixture();
  const hint = input.tempo.find(hint => hint.time >= (start + end) / 2);
  const tempo = [
    ...input.tempo.filter(hint => hint.time < start),
    ...Array.from({ length: 20 }, () => ({ ...hint })),
    ...input.tempo.filter(hint => hint.time >= end),
  ];
  assertUnchangedGrid({ ...input, tempo });
});

test('leaves a long break between supported runs without clicks', () => {
  const regularGaps = Array(16).fill(period);
  const beats = anchorsFromGaps([...regularGaps, 4, ...regularGaps]);
  const beforeBreak = beats[regularGaps.length];
  const afterBreak = beats[regularGaps.length + 1];
  const tempo = [
    ...onsetHints(beats[0], beforeBreak, period),
    ...onsetHints(afterBreak, beats.at(-1), period),
  ];
  const result = assertUnchangedGrid({ beats, tempo, duration: beats.at(-1) + period });
  assert.ok(result.beats.includes(beforeBreak));
  assert.ok(result.beats.includes(afterBreak));
  assert.ok(result.beats.every(time => time <= beforeBreak || time >= afterBreak));
});

test('keeps a gradual acceleration even if onset periods lead the beat decoder', () => {
  const beats = anchorsFromGaps([
    ...Array(8).fill(.55), ...Array(4).fill(.5), ...Array(8).fill(.375),
  ]);
  const tempo = onsetHints(beats[0], beats.at(-1), period);
  const result = assertUnchangedGrid({ beats, tempo, duration: beats.at(-1) + period });
  assert.deepEqual(result.recoveries, []);
});

test('leaves an isolated stretched gap alone even with many confident onsets', () => {
  const regular = Array(12).fill(period);
  const beats = anchorsFromGaps([...regular, .59, ...regular]);
  const tempo = onsetHints(beats[0], beats.at(-1), period);
  assertUnchangedGrid({ beats, tempo, duration: beats.at(-1) + period });
});

test('one repeated onset in each slow interval cannot outweigh several other onsets', () => {
  const { input, start, end } = slowdownFixture();
  const tempo = input.tempo.filter(hint => hint.time < start || hint.time >= end);
  for (let time = start; time < end; time += slowerPeriod) {
    const repeated = { time: time + .05, interval: period, signal_strength: .86 };
    tempo.push(...Array(12).fill(repeated));
    for (const offset of [.15, .25, .35, .45]) {
      tempo.push({ time: time + offset, interval: slowerPeriod, signal_strength: .86 });
    }
  }
  assertUnchangedGrid({ ...input, tempo });
});
