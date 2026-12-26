import { pitchName, type Chord } from './harmony';
import type { Song } from './song';

export type KeyRegion = {
  start: number;
  end: number;
  tonic: string;
  mode: 'major' | 'minor';
};

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MODES = ['major', 'minor'] as const;
const TONICS = Array.from({ length: 12 }, (_, pitch) => pitchName(pitch + 60).slice(0, -1));
const MAX_CHORD_GAP = 1.25;
const WINDOW_RADIUS = 3;

const KEYS = TONICS.flatMap((tonic, pitch) => MODES.map(mode => ({
  tonic, mode, pitch,
  scale: mode === 'major' ? MAJOR : MINOR,
})));

type Evidence = {
  chord: Chord;
  root: number;
  chroma: Float64Array;
};

function chooseKey(window: Evidence[]) {
  const chroma = new Float64Array(12);
  for (const evidence of window) {
    for (let pc = 0; pc < 12; pc++) chroma[pc] += evidence.chroma[pc];
  }
  const total = chroma.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0 || chroma.filter(weight => weight >= total * .025).length < 5) return null;

  const scores = KEYS.flatMap(key => {
    const degree = (pitch: number) => (pitch - key.pitch + 12) % 12;
    const third = key.mode === 'major' ? '3' : '♭3';
    let cadences = 0;
    let tonics = 0;
    for (let index = 0; index < window.length; index++) {
      const { chord, root } = window[index];
      if (degree(root) !== 0 || !chord.intervals.includes(third)) continue;
      tonics++;
      const prior = window[index - 1];
      if (prior && degree(prior.root) === 7 && prior.chord.intervals.includes('3') &&
          chord.start - prior.chord.end < .6) cadences++;
    }
    if (cadences === 0) return [];
    let outside = 0;
    for (let pc = 0; pc < 12; pc++) {
      const step = degree(pc);
      if (key.scale.includes(step)) continue;
      // Raised seventh is normal over the dominant in minor.
      outside += chroma[pc] * (key.mode === 'minor' && step === 11 ? .35 : 1);
    }
    if (outside / total > .22) return [];
    return [{ key, score: 1 - outside / total + .09 * Math.min(2, cadences) + .025 * Math.min(3, tonics) }];
  }).sort((a, b) => b.score - a.score);
  return scores[0] && (!scores[1] || scores[0].score - scores[1].score >= .075) ? scores[0].key : null;
}

/** Local key estimates from adjacent chords and bounded note-duration evidence. */
export function estimateKeys(song: Pick<Song, 'notes' | 'duration'>, chords: Chord[]): KeyRegion[] {
  if (!Number.isFinite(song.duration) || song.duration <= 0 || chords.length < 3) return [];
  const evidence: Evidence[] = chords.filter(chord => chord.end > chord.start && chord.start >= 0 &&
    chord.end <= song.duration && TONICS.includes(chord.root))
    .sort((a, b) => a.start - b.start)
    .map(chord => ({ chord, root: TONICS.indexOf(chord.root), chroma: new Float64Array(12) }));

  // Assign key-down evidence once, at the attack. Pedal tails and octave copies
  // should not dominate a region by accumulating duration across its chords.
  const ordered = [...song.notes].sort((a, b) => a.start - b.start);
  let chordIndex = 0;
  for (const note of ordered) {
    if (!Number.isInteger(note.pitch) || note.pitch < 0 || note.pitch > 127 ||
        !Number.isFinite(note.start) || !Number.isFinite(note.end) || note.end <= note.start) continue;
    while (evidence[chordIndex]?.chord.end <= note.start) chordIndex++;
    const entry = evidence[chordIndex];
    if (!entry || note.start < entry.chord.start) continue;
    const pc = note.pitch % 12;
    entry.chroma[pc] = Math.max(entry.chroma[pc], Math.min(.65, note.end - note.start));
  }

  const regions: KeyRegion[] = [];
  let runStart = 0;
  while (runStart < evidence.length) {
    let runEnd = runStart + 1;
    while (runEnd < evidence.length &&
           evidence[runEnd].chord.start - evidence[runEnd - 1].chord.end <= MAX_CHORD_GAP) runEnd++;
    let active: KeyRegion | undefined;
    let support = 0;
    for (let index = runStart; index < runEnd; index++) {
      const { chord } = evidence[index];
      const window = evidence.slice(Math.max(runStart, index - WINDOW_RADIUS),
        Math.min(runEnd, index + WINDOW_RADIUS + 1));
      const key = chooseKey(window);
      if (active && (!key || active.tonic !== key.tonic || active.mode !== key.mode)) {
        if (support >= 3 && active.end - active.start >= 2) regions.push(active);
        active = undefined;
      }
      if (!key) continue;
      if (active) {
        active.end = chord.end;
        support++;
      } else {
        active = { start: chord.start, end: chord.end, tonic: key.tonic, mode: key.mode };
        support = 1;
      }
    }
    if (active && support >= 3 && active.end - active.start >= 2) regions.push(active);
    runStart = runEnd;
  }
  return regions;
}

// Only label scale roots supported by the local key. Preserve the chord's
// quality and extensions. An inversion changes the bass, not the root degree.
export function romanDegree(chord: Chord, key: KeyRegion) {
  const root = TONICS.indexOf(chord.root);
  const tonic = TONICS.indexOf(key.tonic);
  if (root < 0 || tonic < 0) return;
  const scale = key.mode === "major" ? MAJOR : MINOR;
  const degree = scale.indexOf((root - tonic + 12) % 12);
  if (degree < 0) return;
  const numeral = ["I", "II", "III", "IV", "V", "VI", "VII"][degree];
  const suffix = chord.symbol.slice(chord.root.length).split("/")[0];
  const minor = chord.intervals.includes("♭3");
  const extension = suffix.replace(/^dim/, "°").replace(/^m7♭5/, "ø7").replace(/^m(?!aj)/, "");
  return (minor ? numeral.toLowerCase() : numeral) + extension;
}
