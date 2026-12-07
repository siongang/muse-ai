import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBeatMap, type BeatMapV1 } from '../../src/features/rhythm/beat-map';

const fixture: BeatMapV1 = {
  version: 1,
  revision: 'fixture-r1',
  provenance: { kind: 'authored', source: 'drifting compound-meter passage' },
  runs: [
    { firstPulse: -1, anchors: [
      { id: 'pickup', seconds: .36 },
      { id: 'first', seconds: .85, bar: 1, downbeat: true },
      { id: 'compound-two', seconds: 1.37 },
      { id: 'change', seconds: 1.96, bar: 2, downbeat: true },
      { id: 'asymmetric-two', seconds: 2.24 },
    ] },
    { firstPulse: 6, anchors: [
      { id: 'unknown', seconds: 4.2, downbeat: true },
      { id: 'unknown-two', seconds: 4.72 },
    ] },
  ],
  meters: [
    { from: 'pickup', meter: { unit: 8, groups: [3, 3] } },
    { from: 'change', meter: { unit: 8, groups: [3, 2] } },
    { from: 'unknown', meter: null },
  ],
};

test('interpolates changing pulse lengths in both directions across a pickup and meter change', () => {
  const map = createBeatMap(fixture);
  assert.equal(map.secondsToPulse(.36), -1);
  assert.equal(map.secondsToPulse(.85), 0);
  assert.ok(Math.abs(map.secondsToPulse(1.11)! - .5) < 1e-10);
  assert.ok(Math.abs(map.secondsToPulse(1.665)! - 1.5) < 1e-10);
  for (const seconds of [.36, .5, .85, 1.19, 1.96, 2.24, 4.2, 4.4, 4.72]) {
    const pulse = map.secondsToPulse(seconds);
    assert.notEqual(pulse, null);
    assert.ok(Math.abs(map.pulseToSeconds(pulse!)! - seconds) < 1e-10);
  }
  assert.deepEqual(map.meterAt(1.9), { unit: 8, groups: [3, 3] });
  assert.deepEqual(map.meterAt(2), { unit: 8, groups: [3, 2] });
});

test('bar snapping needs an explicit downbeat, known meter and supported beat time', () => {
  const map = createBeatMap(fixture);
  assert.equal(map.barStartAt(.5), null);
  assert.equal(map.barStartAt(1.5)?.bar, 1);
  assert.equal(map.barStartAt(2.1)?.bar, 2);
  assert.equal(map.barStartAt(4.2), null, 'an unknown meter disables confident bar snapping');
  assert.equal(map.meterAt(6), null);
  assert.equal(map.secondsToPulse(4.2), 6, 'pulse information is independent of meter');
  for (const time of [0, 3, 5, NaN]) {
    assert.equal(map.secondsToPulse(time), null);
    assert.equal(map.barStartAt(time), null);
  }
  assert.equal(map.pulseToSeconds(4), null);
  assert.equal(createBeatMap({ ...fixture, runs: [], meters: [] }).secondsToPulse(0), null);
});

test('rejects unordered and duplicate anchors, unsupported meter references and invalid groups', () => {
  const run = fixture.runs[0];
  for (const anchor of [{ ...run.anchors[0], seconds: .87 }, { ...run.anchors[1], seconds: .36 }]) {
    assert.throws(() => createBeatMap({ ...fixture, runs: [{ ...run, anchors: [anchor, ...run.anchors.slice(1)] }] }), RangeError);
  }
  assert.throws(() => createBeatMap({ ...fixture, runs: [{ ...run, firstPulse: .5 }] }), RangeError);
  assert.throws(() => createBeatMap({
    ...fixture, meters: [{ from: 'missing', meter: null }],
  }), RangeError);
  assert.throws(() => createBeatMap({
    ...fixture, meters: [{ from: 'pickup', meter: { unit: 8, groups: [0, 3] } }],
  }), RangeError);
});

test('does not infer the start of the next bar when its downbeat is missing', () => {
  const map = createBeatMap({
    ...fixture, runs: [{ ...fixture.runs[0], anchors: [
      ...fixture.runs[0].anchors, { id: 'unlabelled', seconds: 2.6 },
    ] }], meters: fixture.meters.slice(0, 2),
  });
  assert.equal(map.barStartAt(2.24)?.id, 'change');
  assert.equal(map.barStartAt(2.6), null);
});
