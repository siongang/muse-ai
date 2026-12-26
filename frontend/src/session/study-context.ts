import type { Song } from "./song";
import type { Chord } from "./harmony";
import { estimateKeys, romanDegree } from "./key-analysis";

export type Measure = { start: number; end: number; number: number; meter?: string };
type Tempo = { start: number; end: number; label: string };

export function studyTiming(song: Song, estimated?: readonly Measure[]) {
  const bars: readonly Measure[] = song.barStarts?.length
    ? song.barStarts.map((start, i, all) => ({ start, end: all[i + 1] ?? song.duration, number: i + 1 }))
    : estimated ?? [];
  const tempi: Tempo[] = [];
  if (song.tempoMap?.length) {
    song.tempoMap.forEach(({ time, microsecondsPerQuarter }, i, changes) => {
      tempi.push({ start: time, end: changes[i + 1]?.time ?? song.duration,
        label: "♩ = " + Math.round(60_000_000 / microsecondsPerQuarter) });
    });
  } else if (song.bpm) {
    tempi.push({ start: 0, end: song.duration, label: "♩ = " + Math.round(song.bpm) });
  } else {
    // DuET supplies measure endpoints, not individual beats. Show a mean
    // quarter-note rate for complete bars only. Never carry it across gaps.
    for (const { number, start, end, meter } of bars) {
      if (!number || !meter) continue;
      const [count, unit] = meter.split("/").map(Number);
      const bpm = Math.round(240 * count / unit / (end - start));
      if (Number.isFinite(bpm) && bpm > 0) tempi.push({ start, end, label: meter + " · ♩ ≈ " + bpm });
    }
  }
  return { bars, tempi };
}

export function studyHarmony(song: Song, chords: Chord[]) {
  const keys = estimateKeys(song, chords);
  const labels = new Map<Chord, { numeral: string; key: string }>();
  let k = 0;
  for (const chord of chords) {
    while (keys[k]?.end <= chord.start) k++;
    const key = keys[k];
    if (!key || key.start > chord.start) continue;
    const numeral = romanDegree(chord, key);
    if (numeral) labels.set(chord, { numeral, key: key.tonic + " " + key.mode });
  }
  return { keys, labels };
}

export type StudyHarmony = ReturnType<typeof studyHarmony>;
export type StudyTiming = ReturnType<typeof studyTiming>;
