import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeChords, chordIndexAt } from '../../src/features/study/harmony';
import type { Song } from '../../src/features/study/song';

function voicing(pitches: number[], start: number, end: number, soundEnd = end, velocity = 80): Song['notes'] {
  return pitches.map(pitch => ({ id: `${pitch}-${start}`, pitch, start, end, soundEnd, velocity }));
}

for (const kind of ['midi', 'audio'] as const) {
  function analyze(notes: Song['notes']) {
    return analyzeChords({ id: 'fixture', title: 'Fixture', kind, duration: 4, notes });
  }

  test(`${kind} keeps a fresh inverted chord clear of old pedal tails`, () => {
    const chords = analyze([
      ...voicing([36, 48, 52, 55], 0, .5, 1.5),
      ...voicing([36], .1, .2, 1.5),
      ...voicing([36], .3, .4, 1.5),
      ...voicing([53, 55, 59, 62], .5, 1.5),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
      [[0, .5, 'C'], [.5, 1.5, 'G7/F']]);
  });

  test(`${kind} recognizes a soft tonic through a loud dominant's pedal tail`, () => {
    const chords = analyze([
      ...voicing([43, 47, 50, 53], 0, .95, 1.31, 100),
      ...voicing([48], 1, 2, 2, 45),
      ...voicing([52], 1.03, 2, 2, 45),
      ...voicing([55], 1.06, 1.12, 1.12, 45),
      ...voicing([55], 1.12, 2, 2, 45),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
      [[0, 1, 'G7'], [1, 2, 'C']]);
    assert.deepEqual(chords[1].pitches, [48, 52, 55]);
  });

  test(`${kind} retains a played seventh through pedal sustain`, () => {
    const chords = analyze([
      ...voicing([48, 52, 55], 0, 1, 1, 45),
      ...voicing([59], 0, .3, 1, 100),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, 1, 'Cmaj7']]);
  });

  test(`${kind} preserves clean fast changes including a returning tonic`, () => {
    const chords = analyze([
      ...voicing([48, 52, 55], 0, .2),
      ...voicing([43, 47, 50, 53], .2, .4),
      ...voicing([48, 52, 55], .4, .6),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
      [[0, .2, 'C'], [.2, .4, 'G7'], [.4, .6, 'C']]);
  });

  test(`${kind} keeps a clearly rearticulated seventh between two triads`, () => {
    const chords = analyze([
      ...voicing([48, 52, 55], 0, .4),
      ...voicing([48, 52, 55, 58], .4, .6),
      ...voicing([48, 52, 55], .6, 1),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
      [[0, .4, 'C'], [.4, .6, 'C7'], [.6, 1, 'C']]);
  });

  test(`${kind} retains a rolled chord through repeated notes and a passing upper tone`, () => {
    const chords = analyze([
      ...voicing([48], 0, 1),
      ...voicing([52], .035, 1),
      ...voicing([55], .07, .38),
      ...voicing([55], .36, 1),
      ...voicing([62], .45, .65),
    ]);
    assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, 1, 'C']]);
  });
}

test('audio omits a short one-note extension at release and keeps a silent break', () => {
  const notes = [
    ...voicing([48, 52, 55], 0, .56),
    ...voicing([62], .4, .56),
    ...voicing([48, 52, 55], .7, 1.05),
  ];
  const chords = analyzeChords({ id: 'release', title: 'Release', kind: 'audio', duration: 2, notes });
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
    [[0, .4, 'C'], [.7, 1.05, 'C']]);
});

test('audio rejoins the same harmony across a short unsupported voicing while keys remain sounding', () => {
  const notes = [
    ...voicing([48, 55], 0, 1.1),
    ...voicing([52], 0, .4),
    ...voicing([51], .42, .58),
    ...voicing([52], .59, 1.1),
  ];
  const chords = analyzeChords({ id: 'overlap', title: 'Overlap', kind: 'audio', duration: 2, notes });
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, 1.1, 'C']]);
});

test('audio follows a repeated arpeggio through pedal-held key releases', () => {
  const attacks = [
    [48, .07, .13], [57, .165, .225], [60, .26, .32], [64, .355, .415],
    [57, .45, .51], [60, .545, .605], [69, .64, .7], [72, .735, .795],
    [76, .83, .89], [69, .925, .985], [72, 1.02, 1.08],
  ];
  const notes = [
    ...voicing([29, 41], 0, .9, 1.25),
    ...attacks.flatMap(([pitch, start, end]) => voicing([pitch], start, end, 1.25)),
    ...voicing([43, 47, 50, 53], 1.4, 1.6),
    ...voicing([48, 52, 55], 1.6, 1.8),
  ];
  const chords = analyzeChords({ id: 'arpeggio', title: 'Arpeggio', kind: 'audio', duration: 2, notes });
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
    [[.355, 1.25, 'Fmaj7'], [1.4, 1.6, 'G7'], [1.6, 1.8, 'C']]);
});

test('audio leaves a quick monophonic melody and its silence unlabeled', () => {
  const notes = [
    ...voicing([60], 0, .065), ...voicing([64], .09, .155), ...voicing([67], .18, .245),
    ...voicing([64], .27, .335), ...voicing([72], .36, .425), ...voicing([76], .45, .515),
    ...voicing([79], .54, .605), ...voicing([76], .63, .695),
  ];
  const chords = analyzeChords({ id: 'melody', title: 'Melody', kind: 'audio', duration: 1, notes });
  assert.deepEqual(chords, []);
});

function analyzeRecording(notes: Song['notes']) {
  return analyzeChords({ id: 'recording', title: 'Recording', kind: 'audio', duration: 2, notes });
}

test('audio carries supported harmony through conflicting pedal tails to the next attack', () => {
  const chords = analyzeRecording([
    ...voicing([48, 55], 0, .55, .7),
    ...voicing([52], 0, .36, .48),
    ...voicing([58, 59], .36, .55, .66),
    ...voicing([43, 47, 50, 53], .55, 1.1),
  ]);
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
    [[0, .55, 'C'], [.55, 1.1, 'G7']]);
});

test('audio keeps the chord through an octave release and a returning bass', () => {
  const chords = analyzeRecording([
    ...voicing([48], 0, .4),
    ...voicing([52, 55, 60], 0, 1),
    ...voicing([48], .62, 1),
  ]);
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, 1, 'C']]);
});

test('audio suppresses brief upper notes that suggest a different chord over the same bass', () => {
  const chords = analyzeRecording([
    ...voicing([48, 55], 0, .9),
    ...voicing([52], 0, .3),
    ...voicing([51, 56], .3, .62),
    ...voicing([52], .62, .9),
  ]);
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]), [[0, .9, 'C']]);
});

test('audio preserves an articulated legato change using a common held tone', () => {
  const chords = analyzeRecording([
    ...voicing([48, 52], 0, .4),
    ...voicing([55], 0, 1),
    ...voicing([39, 46], .4, .59),
    ...voicing([48, 52], .59, 1),
  ]);
  assert.deepEqual(chords.map(({ start, end, symbol }) => [start, end, symbol]),
    [[0, .4, 'C'], [.4, .59, 'E♭'], [.59, 1, 'C']]);
});

test('Study resolves a chord directly at each seek and leaves rests unlabelled', () => {
  const chords = analyzeRecording([
    ...voicing([48, 52, 55], .1, .4),
    ...voicing([43, 47, 50, 53], .52, .95),
    ...voicing([40, 55, 60], .95, 1.13),
  ]);
  const seekPositions = [1.13, .95, .52, .4, .1, 0, .949, .999, .51, .399, .6, 2];
  assert.deepEqual(seekPositions.map(position => chords[chordIndexAt(chords, position)]?.symbol ?? null),
    [null, 'C/E', 'G7', null, 'C', null, 'G7', 'C/E', null, 'C', 'G7', null]);
});
