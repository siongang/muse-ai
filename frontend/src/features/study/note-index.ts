import type { Note, Song } from "./song";

function lowerBound(notes: Note[], time: number) {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle].start < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function prepareNotes(song: Song) {
  const notes = [...song.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  let largestDuration = 0;
  let min = 127;
  let max = 0;
  for (const note of notes) {
    largestDuration = Math.max(largestDuration, note.soundEnd - note.start);
    min = Math.min(min, note.pitch);
    max = Math.max(max, note.pitch);
  }

  return {
    notes,
    lastIndexAt: (time: number) => lowerBound(notes, time + 0.000001) - 1,
    bounds: (notes.length ? [min, max] : [48, 72]) as [number, number],
    between(start: number, end: number) {
      return notes
        .slice(lowerBound(notes, start - largestDuration), lowerBound(notes, end))
        .filter((note) => note.soundEnd > start);
    },
  };
}
