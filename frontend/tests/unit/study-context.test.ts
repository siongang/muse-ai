import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleSong } from '../../src/session/example';
import { analyzeChords } from '../../src/session/harmony';
import { studyHarmony, studyTiming } from '../../src/session/study-context';
import { studyMarks } from '../../src/features/timeline/study-marks';
import { timelineMarks } from '../../src/features/timeline/timeline-marks';

test('Study keeps uncertain keys blank and labels supported chords', () => {
  const song = exampleSong();
  const chords = analyzeChords(song);
  const { labels } = studyHarmony(song, chords);
  assert.equal(labels.get(chords[0]), undefined);
  assert.equal(chords[3].symbol, 'Dm7');
  assert.deepEqual(labels.get(chords[3]), { numeral: 'ii7', key: 'C major' });
});

test('DuET marks preserve pickup, gaps and compound meter without guessing beats', () => {
  const timing = studyTiming({ ...exampleSong(), barStarts: undefined, bpm: undefined }, [
    { number: 0, start: 0, end: 0.5, meter: '4/4' },
    { number: 1, start: 0.5, end: 2.5, meter: '4/4' },
    { number: 3, start: 5, end: 6.5, meter: '6/8' },
  ]);
  const marks = timelineMarks({ start: 0, seconds: 8 });
  const { ruler, grid, bands } = studyMarks(0, 8, marks, timing);
  assert.deepEqual(ruler.map(m => m.label), ['Pickup', '≈ 1', '3s', '4s', '≈ 3', '7s']);
  assert.deepEqual(grid.map(m => m.at), [0, .5, 3, 4, 5, 7]);
  assert.deepEqual(bands.map(b => [b.start, b.end, b.tempo]),
    [[.5, 2.5, '4/4 · ♩ ≈ 120'], [5, 6.5, '6/8 · ♩ ≈ 120']]);
});

test('Study keeps quarter-note grid and authored tempo changes inside a partial measure', () => {
  const song = { ...exampleSong(), tempoMap: [
    { time: 0, microsecondsPerQuarter: 500000 }, { time: 2, microsecondsPerQuarter: 600000 },
  ] };
  const marks = timelineMarks({ ...song, start: 1, seconds: 2 });
  const { ruler, grid, bands } = studyMarks(1, 2, marks, studyTiming(song));
  assert.deepEqual(ruler.map(m => m.left), [-50, 50]);
  assert.deepEqual(grid.map(m => m.at), [1, 1.5, 2, 2.6]);
  assert.deepEqual(bands.map(b => [b.start, b.end, b.tempo]), [[1, 2, '♩ = 120'], [2, 3, '♩ = 100']]);
});
