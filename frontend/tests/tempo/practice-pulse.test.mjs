import assert from 'node:assert/strict';
import test from 'node:test';
import { groupPulse, practicePulse } from './practice-pulse.mjs';

const straight = (n, period = .5, offset = 0) => Array.from({ length: n }, (_, i) => offset + i * period);
const pulse = (beats, tempo = [], options) => practicePulse({ beats, duration: 60, tempo }, options);

test('filters invalid and duplicate events, keeps original timestamps intact', () => {
  const beats = Object.freeze([NaN, 1, -1, .5, 0, 1.5, 1, 2, 3, 2.5, Infinity, 60]);
  assert.deepEqual(pulse(beats).beats, straight(7));
  assert.deepEqual(pulse([0, 1]).beats, []);
  assert.deepEqual(pulse([0, .01, .02, .03]).beats, []);
});

test('follows a sustained change and does not quantize individual attacks', () => {
  const beats = [...straight(8), ...straight(9, .375, 4)];
  beats[2] += .045;
  const result = pulse(beats);
  assert.deepEqual(result.sections.map(s => s.bpm), [120, 160]);
  assert.equal(result.beats[2], 1);
  assert.equal(result.beats.at(-1), 7);
  assert.equal(result.downbeats.length, 0);
  const fixed = pulse(beats, [], { steady: true });
  assert.equal(fixed.sections.length, 1);
});

test('uses interval predictions to resist clustered events and fill a missing pulse', () => {
  const hints = straight(65, .125).map(time => ({ time, interval: .5 }));
  const beats = straight(17).filter(t => t !== 5);
  beats.push(1.05, 1.11, 1.16, 1.18, 1.25);
  assert.deepEqual(pulse(beats, hints).beats, straight(17));
});

test('does not bridge silence or infer bar starts without explicit grouping', () => {
  const result = pulse([...straight(9), ...straight(9, .5, 14)]);
  assert.deepEqual(result.beats, [...straight(9), ...straight(9, .5, 14)]);
  assert.deepEqual(groupPulse(result, 0).downbeats, []);
  const grouped = groupPulse(result, 4, 1);
  assert.deepEqual(grouped.downbeats, [.5, 2.5, 14.5, 16.5]);
  assert.ok(grouped.measures.every(m => m.end - m.start === 2));
  assert.deepEqual(grouped.beats, result.beats);
});

test('smooths gradual rubato while respecting each 4, 8 and 16 beat boundary', () => {
  const beats = [0];
  for (let i = 1; i <= 32; i++) beats.push(beats.at(-1) + .4 + i * .004 + (i % 2 ? .03 : -.03));
  for (const size of [4, 8, 16]) {
    const p = pulse(beats, [], { size });
    assert.equal(p.beats.length, beats.length);
    assert.ok(p.sections.at(-1).bpm < p.sections[0].bpm);
    assert.ok(p.beats.every((time, i) => i % size || Math.abs(time - beats[i]) < .00001));
  }
});

test('retains tempo at both limits of the practice range', () => {
  for (const bpm of [40, 228]) {
    const result = pulse(straight(17, 60 / bpm));
    assert.equal(result.beats.length, 17);
    assert.ok(result.sections.every(section => Math.abs(section.bpm - bpm) < 1e-7));
  }
});
