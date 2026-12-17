import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleSong } from '../../src/features/study/example';
import { analyzeChords, pitchName } from '../../src/features/study/harmony';
import type { Note, Song } from '../../src/features/study/song';

function notes(pitches: number[], start: number, end: number, soundEnd = end): Note[] {
  return pitches.map(pitch => ({ id: `${pitch}-${start}`, pitch, start, end, soundEnd, velocity: 70 }));
}

function analyze(notes: Note[], duration = 4) {
  const song: Song = { id: 'chords', title: 'Chords', kind: 'midi', duration, notes };
  return analyzeChords(song);
}

test('recognizes the demonstration progression and retains the opening voicing', () => {
  const chords = analyzeChords(exampleSong());
  assert.deepEqual(chords.filter(chord => chord.start < 16).map(chord => chord.symbol),
    ['Fmaj7', 'Em7', 'Am7', 'Dm7', 'G7', 'Cmaj7', 'C7', 'Fmaj7']);
  assert.equal(chords[0].start, 0);
  assert.deepEqual(chords[0].pitches, [41, 48, 57, 60, 64]);
  assert.deepEqual(chords[0].tones, ['F', 'A', 'C', 'E']);
});

test('infers inversions and dominant extensions from their voicings', () => {
  const chords = analyze([
    ...notes([52, 60, 67], .2, .9),
    ...notes([43, 59, 62, 65, 69], 1.5, 2.5),
  ]);
  assert.deepEqual(chords.map(chord => chord.symbol), ['C/E', 'G9']);
  assert.deepEqual(chords.map(chord => [chord.start, chord.end]), [[.2, .9], [1.5, 2.5]]);
  assert.deepEqual(chords[1].tones, ['G', 'B', 'D', 'F', 'A']);
  assert.deepEqual(chords[1].intervals, ['1', '3', '5', '♭7', '9']);
  assert.equal(pitchName(60), 'C4');
  assert.equal(pitchName(58), 'B♭3');
});

test('honors pedal sustain without filling gaps or labeling a monophonic melody', () => {
  const chords = analyze([
    ...notes([48, 52, 55], 0, .5, 1),
    ...notes([60], 1.5, 1.8),
    ...notes([62], 1.8, 2.1),
    ...notes([64], 2.1, 2.5),
    ...notes([60, 61, 62, 63, 64, 65], 3, 3.7),
  ]);
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, 1, 'C']]);
  assert.deepEqual(analyze([]), []);
});

test('uses bounded evidence for overlapping rolls and retains their first attack', () => {
  const roll = [
    ...notes([48], .1, .29),
    ...notes([52], .20, .50),
    ...notes([55], .31, .6),
  ];
  const chords = analyze(roll);
  assert.deepEqual(chords.map(chord => [chord.start, chord.end, chord.symbol]), [[.1, .48, 'C']]);
  assert.deepEqual(analyze([
    ...notes([48], .1, .21),
    ...notes([52], .2, .32),
    ...notes([55], .31, .43),
    ...notes([57], .42, .54),
    ...notes([59], .53, .64),
  ]), []);
  assert.deepEqual(analyze([
    ...notes([48], .1, .2),
    ...notes([52], .2, .3),
    ...notes([55], .3, .4),
  ]), []);
});
