import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareCountIn, prepareMetronome } from '../../src/features/rhythm/metronome';
import type { BeatMapV1 } from '../../src/features/rhythm/beat-map';

const sound = (duration: number) => ({ duration }) as AudioBuffer;
const sounds = { downbeat: sound(.03), pulse: sound(.02), subdivision: sound(.01) };

test('follow click uses drifting anchors, compound subdivisions, and stays silent in gaps', () => {
  const map: BeatMapV1 = {
    version: 1, revision: 'r1', provenance: { kind: 'authored', source: 'fixture' },
    runs: [
      { firstPulse: 0, anchors: [
        { id: 'one', seconds: .2, downbeat: true }, { id: 'two', seconds: .8 },
        { id: 'three', seconds: 1.55, downbeat: true },
      ] },
      { firstPulse: 6, anchors: [{ id: 'after-gap', seconds: 3 }, { id: 'end', seconds: 3.4 }] },
    ],
    meters: [{ from: 'one', meter: { unit: 8, groups: [3, 3] } }, { from: 'after-gap', meter: null }],
  };
  const result = prepareMetronome('click', { mode: 'follow', map }, { duration: 3.4, gain: .35, subdivisions: true }, sounds);
  assert.deepEqual(result.clips.map(clip => [Math.round(clip.start * 100), clip.buffer.duration]), [
    [20, .03], [40, .01], [60, .01], [80, .02], [105, .01], [130, .01], [155, .03], [300, .02],
  ]);
  assert.equal(result.gain, .35);
  assert.equal(result.kind, 'click');
});

test('fixed click runs from zero with weighted accents and a half-open end', () => {
  const result = prepareMetronome('click', { mode: 'fixed', bpm: 120, meter: { unit: 8, groups: [3, 3] } },
    { duration: 1.015, gain: 1, subdivisions: false }, sounds);
  assert.deepEqual(result.clips.map(clip => [clip.start, clip.buffer]), [
    [0, sounds.downbeat], [.5, sounds.pulse], [1, sounds.downbeat],
  ]);
  assert.ok(Math.abs(result.clips[2].duration - .015) < 1e-12);
});

test('count-in rotates an authored bar to land on the selected beat', () => {
  const map: BeatMapV1 = {
    version: 1, revision: 'r1', provenance: { kind: 'authored', source: 'fixture' },
    runs: [{ firstPulse: 0, anchors: [
      { id: 'down', seconds: .25, downbeat: true },
      { id: 'two', seconds: .75 },
      { id: 'next', seconds: 1.5, downbeat: true },
    ] }],
    meters: [{ from: 'down', meter: { unit: 8, groups: [3, 3] } }],
  };
  const lead = prepareCountIn('click', { mode: 'follow', map }, .75, true, sounds);
  assert.deepEqual(lead, { trackId: 'click', targetSeconds: .75, duration: 1.25, repeat: true,
    pulses: [{ seconds: 0, buffer: sounds.pulse }, { seconds: .75, buffer: sounds.downbeat }],
  });
  assert.equal(prepareCountIn('click', { mode: 'follow', map }, .8, false, sounds), null);
  assert.equal(prepareCountIn('click', { mode: 'follow', map }, 1.5, false, sounds), null);
});

test('fixed count-in preserves the target phase in compound meter', () => {
  const timing = { mode: 'fixed', bpm: 120, meter: { unit: 8, groups: [3, 3] } } as const;
  const lead = prepareCountIn('click', timing, .5, false, sounds);
  assert.equal(lead?.duration, 1);
  assert.deepEqual(lead?.pulses, [
    { seconds: 0, buffer: sounds.pulse }, { seconds: .5, buffer: sounds.downbeat },
  ]);
  assert.equal(prepareCountIn('click', timing, .25, false, sounds), null);
});
