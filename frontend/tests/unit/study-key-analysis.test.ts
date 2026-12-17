import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeChords } from '../../src/features/study/harmony';
import { estimateKeys } from '../../src/features/study/key-analysis';
import type { Song } from '../../src/features/study/song';

const C = [48, 52, 55];
const F = [41, 45, 48];
const G7 = [43, 47, 50, 53];
const Dm = [50, 53, 57];
const Am = [45, 48, 52];
const E7 = [40, 44, 47, 50];
const cMajor = [C, F, G7, C, Dm, G7, C, C];
const aMinor = [Am, Dm, E7, Am, Dm, E7, Am, Am];

function segment(voicings: number[][], offset = 0): Song['notes'] {
  return voicings.flatMap((pitches, index) => pitches.map(pitch => ({
    id: `${offset + index}-${pitch}`, pitch, start: offset + index,
    end: offset + index + .9, soundEnd: offset + index + .9, velocity: 75,
  })));
}

function analyze(notes: Song['notes']) {
  const song: Song = { id: 'keys', title: 'Keys', kind: 'midi', notes, duration: 24 };
  return estimateKeys(song, analyzeChords(song));
}

test('leaves silence, melody, isolated chords and ambiguous loops without a key', () => {
  assert.deepEqual(analyze([]), []);
  assert.deepEqual(analyze(segment([[60], [64], [67], [65], [64], [62], [60]])), []);
  assert.deepEqual(analyze(segment([C, C, C, C])), []);
  assert.deepEqual(analyze(segment([C, Am, F, Dm, C, Am, F, Dm])), []);
});

test('holds a major or minor key across different chords', () => {
  assert.deepEqual(analyze(segment(cMajor)), [{ start: 0, end: 7.9, tonic: 'C', mode: 'major' }]);
  assert.deepEqual(analyze(segment(aMinor)), [{ start: 0, end: 7.9, tonic: 'A', mode: 'minor' }]);
});

test('detects relative-key modulation through separate cadences', () => {
  const regions = analyze([...segment(cMajor), ...segment(aMinor, 8)]);
  assert.deepEqual(regions.map(({ tonic, mode }) => [tonic, mode]), [['C', 'major'], ['A', 'minor']]);
  assert.equal(regions[0].start, 0);
  assert.equal(regions[1].end, 15.9);
  assert.ok(regions[0].end <= regions[1].start && Math.abs(regions[1].start - 8) <= 2);
});

test('keeps a long quiet break outside key regions', () => {
  assert.deepEqual(analyze([...segment(cMajor), ...segment(cMajor, 12)]), [
    { start: 0, end: 7.9, tonic: 'C', mode: 'major' },
    { start: 12, end: 19.9, tonic: 'C', mode: 'major' },
  ]);
});
