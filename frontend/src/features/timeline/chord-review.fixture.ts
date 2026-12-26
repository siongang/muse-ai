import { exampleSong } from "@/session/example";
import { analyzeChords } from "@/session/harmony";

// Bars 5–12 from the existing demo. Form, local keys and tempo changes are
// authored for layout review. They aren't estimates from the recording pipeline.
export const sections = [
  { label: "A", key: "C major", bpm: 118, count: 2, color: "#8bc6ff" },
  { label: "B", key: "F major", bpm: 112, count: 4, color: "#6edbc4" },
  { label: "A′", key: "C major", bpm: 122, count: 2, color: "#8bc6ff" },
];
const analysis = [
  ["V7", "Dominant"], ["Imaj7", "Tonic"], ["V7", "Dominant"], ["Imaj7", "Tonic"],
  ["vi9", "Submediant"], ["V7/V", "Secondary dominant"], ["iii7", "Mediant"], ["V7/ii", "Secondary dominant"],
];
const demo = exampleSong();
const harmony = analyzeChords(demo);
const excerpt = sections.flatMap(section => Array.from({ length: section.count }, () => section));
const boundaries = [0];
for (const { bpm } of excerpt) boundaries.push(boundaries.at(-1)! + 240 / bpm);

export const duration = boundaries.at(-1)!;
export const bars = excerpt.map((section, index) => {
  const number = 5 + index;
  const start = boundaries[index];
  const end = boundaries[index + 1];
  const chord = harmony.find(c => c.start >= (number - 1) * 2 && c.start < number * 2)!;
  const [numeral, role] = analysis[index];
  return { number, section, chord, numeral, role, start, end, width: (end - start) / duration * 100 + "%" };
});

// Keep every note and its pedal tail on the same source axis as the ruler.
function toTime(seconds: number) {
  const bar = seconds / 2 - 4;
  const index = Math.floor(bar);
  return index >= bars.length ? duration : bars[index].start + (bar - index) * (bars[index].end - bars[index].start);
}

export const passageNotes = demo.notes.filter(n => n.start >= 8 && n.start < 24).map(note => ({
  ...note, start: toTime(note.start), end: toTime(note.end), soundEnd: toTime(note.soundEnd),
}));
export const beats = bars.flatMap(({ start, end }) =>
  [0, 1, 2, 3].map(beat => start + (end - start) * beat / 4)
).concat(duration);
