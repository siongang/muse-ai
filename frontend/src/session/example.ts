import type { Note, Song } from "./song";

type PhraseNote = [pitch: number, beat: number, length: number, velocity: number];

type Bar = {
  voicing: number[];
  hold: number;
  phrase: PhraseNote[];
};

const bars: Bar[] = [
  { voicing: [41, 48, 57, 60, 64], hold: 3.65, phrase: [
    [69, 1.5, 0.58, 75], [72, 2.25, 0.85, 79], [69, 3.5, 0.35, 63],
  ] },
  { voicing: [40, 47, 55, 59, 62], hold: 2.45, phrase: [
    [67, 0.75, 0.9, 74], [71, 2, 0.55, 72], [67, 2.75, 0.55, 69], [64, 3.5, 0.38, 65],
  ] },
  { voicing: [45, 52, 55, 60, 64], hold: 3.75, phrase: [
    [72, 0.5, 1.4, 78], [71, 2.25, 0.35, 66], [69, 2.75, 1.02, 72],
  ] },
  { voicing: [50, 53, 57, 60, 65], hold: 2.8, phrase: [
    [65, 1.5, 0.72, 72], [69, 2.4, 0.4, 68], [72, 3, 0.53, 76], [74, 3.65, 0.27, 69],
  ] },
  { voicing: [43, 50, 55, 59, 65], hold: 3.72, phrase: [
    [74, 0.01, 0.81, 77], [71, 1.5, 0.85, 75], [67, 2.8, 0.62, 67], [65, 3.58, 0.33, 64],
  ] },
  { voicing: [48, 55, 59, 64, 67], hold: 3.7, phrase: [
    [76, 1, 1.35, 78], [74, 2.5, 0.45, 70], [72, 3, 0.73, 71],
  ] },
  { voicing: [48, 55, 58, 64, 67], hold: 2.75, phrase: [
    [70, 0.75, 0.9, 76], [67, 2.25, 0.51, 69], [64, 2.95, 0.38, 66], [63, 3.5, 0.35, 60],
  ] },
  { voicing: [41, 48, 57, 60, 64], hold: 3.27, phrase: [
    [65, 0.3, 0.63, 71], [69, 1.25, 1.57, 77], [60, 3.55, 0.35, 60],
  ] },
  { voicing: [50, 57, 60, 64, 65], hold: 3.78, phrase: [
    [76, 0.65, 0.9, 77], [77, 1.78, 0.48, 75], [76, 2.35, 0.5, 70], [72, 3, 0.78, 68],
  ] },
  { voicing: [43, 50, 53, 59, 67], hold: 2.83, phrase: [
    [71, 0.76, 1.45, 77], [74, 2.52, 0.44, 74], [77, 3.05, 0.43, 78], [79, 3.57, 0.38, 83],
  ] },
  { voicing: [40, 47, 55, 62, 67], hold: 3.65, phrase: [
    [79, 0, 1.34, 84], [76, 1.58, 0.53, 79], [74, 2.25, 0.9, 72], [71, 3.35, 0.51, 70],
  ] },
  { voicing: [45, 52, 55, 61, 64], hold: 3.4, phrase: [
    [73, 0.45, 1.16, 79], [76, 2, 0.51, 78], [73, 2.63, 0.41, 73], [70, 3.43, 0.42, 71],
  ] },
  { voicing: [50, 57, 60, 65, 69], hold: 3.25, phrase: [
    [69, 2.35, 0.48, 70], [72, 3, 0.51, 74], [74, 3.57, 0.38, 76],
  ] },
  { voicing: [43, 50, 53, 59, 67], hold: 3.65, phrase: [
    [77, 0.52, 1.21, 81], [74, 2, 0.44, 75], [71, 2.57, 0.82, 71],
  ] },
  { voicing: [48, 55, 58, 64, 67], hold: 3.2, phrase: [
    [72, 0.43, 0.62, 77], [70, 1.28, 1.06, 74], [67, 2.72, 0.52, 68], [64, 3.5, 0.35, 62],
  ] },
  { voicing: [41, 48, 55, 57, 60, 64], hold: 3.76, phrase: [
    [65, 0.02, 0.81, 72], [69, 0.9, 0.72, 71], [72, 1.68, 0.75, 70], [67, 2.5, 1.25, 65],
  ] },
];

export function exampleSong(): Song {
  const bpm = 120;
  const secondsPerBeat = 60 / bpm;
  const notes: Note[] = [];
  for (const [barIndex, { voicing, hold, phrase }] of bars.entries()) {
    const barStart = 4 * barIndex;
    const addNote = (pitch: number, beat: number, length: number, velocity: number, pedal = 0) => {
      const start = (barStart + beat) * secondsPerBeat;
      const end = start + length * secondsPerBeat;
      const soundEnd = Math.min((barStart + 4) * secondsPerBeat, end + pedal * secondsPerBeat);
      notes.push({ id: `after-hours-${notes.length}`, pitch, start, end, soundEnd, velocity });
    };

    voicing.forEach((pitch, index) => {
      const start = barIndex === 0 ? 0 : index * 0.017;
      const length = hold - index * 0.035;
      const velocity = [77, 65, 67, 61, 64, 58][index] + (barIndex % 5);
      addNote(pitch, start, length, velocity, index < 2 ? 0.28 : 0.17);
    });
    for (const [pitch, beat, length, velocity] of phrase) {
      addNote(pitch, beat, length, velocity, 0.07);
    }
  }
  return {
    id: "example-after-hours", title: "After Hours", kind: "example",
    duration: bars.length * 4 * secondsPerBeat,
    notes: notes.sort((a, b) => a.start - b.start),
    bpm,
    barStarts: bars.map((_, index) => index * 4 * secondsPerBeat),
  };
}
